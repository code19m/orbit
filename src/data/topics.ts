import {
  arrayRemove,
  arrayUnion,
  type DocumentReference,
  type DocumentSnapshot,
  deleteDoc,
  doc,
  getCountFromServer,
  getDocsFromServer,
  limit,
  orderBy,
  type QuerySnapshot,
  query,
  runTransaction,
  setDoc,
  type Transaction,
  type UpdateData,
  type WriteBatch,
  where,
} from 'firebase/firestore';
import * as v from 'valibot';
import { LIMITS } from '~/domain/model';
import { cutText } from '~/domain/text';
import {
  ENGLISH,
  ENGLISH_KINDS,
  isListedTopic,
  listedTopicId,
  tidyTopicName,
  topicKey,
} from '~/domain/topics';
import { writeInBatches } from './batch';
import { listOf } from './copies';
import { parseDocs, type Source, snapshotStream } from './live';
import { parseTopic, type Topic } from './schemas';
import { cardsRef, itemsRef, topicRef, topicsRef, type UserStore } from './store';

const StoredTopic = v.object({ name: v.string() });

const byName = (store: UserStore) => query(topicsRef(store), orderBy('name'));

/**
 * The learner's list of topics: English, then the topics they added, by name. English is there
 * before it is stored, and under its own name whatever is stored.
 */
export function topicsStream(store: UserStore): Source<Topic[]> {
  return snapshotStream(byName(store), (snapshot) => [
    ENGLISH,
    ...parseDocs(snapshot.docs, parseTopic).filter(
      (topic) => topic.id !== ENGLISH.id && isListedTopic(topic.id),
    ),
  ]);
}

/** The list as this device stored it (copies.ts), or null when it cannot be shown. */
export const parseTopicList = listOf((id, stored): Topic | null => {
  const topic = v.safeParse(StoredTopic, stored);
  return topic.success ? { id, name: topic.output.name } : null;
});

/** A topic name tidied (domain/topics.ts), cut to the limit. Fails for a blank name. */
function topicName(name: string): string {
  const clean = cutText(tidyTopicName(name), LIMITS.topicName).trim();
  if (clean === '') throw new Error('A topic needs a name.');
  return clean;
}

/**
 * Adds a topic to the learner's list, its name tidied and cut to the limit. Fails for a blank
 * name. Settings refuses a name another topic has (screens.md §9) before it calls this.
 */
export async function addTopic(store: UserStore, name: string, now: Date): Promise<void> {
  const id = listedTopicId(doc(topicsRef(store)).id);
  await setDoc(topicRef(store, id), { name: topicName(name), createdAt: now });
}

/**
 * The topics that are still on the list. They come from a screen or a stored item, which may be
 * old, so they are read here, inside the caller's transaction. When one is deleted after this
 * read, the commit fails and Firestore runs the transaction again, so an item never gets the id
 * of a deleted topic ({@link deleteTopic}). Call it after the transaction's other reads, before
 * its writes.
 */
export async function stillListed(
  tx: Transaction,
  store: UserStore,
  topicIds: readonly string[],
): Promise<string[]> {
  const listed = topicIds.filter(isListedTopic);
  const there = await Promise.all(
    listed.map(async (id) => id === ENGLISH.id || (await tx.get(topicRef(store, id))).exists()),
  );
  return listed.filter((_, index) => there[index]);
}

/** The topic is no longer stored: it was deleted, for example on another device. */
export class TopicDeletedError extends Error {
  constructor() {
    super('The topic was deleted.');
    this.name = 'TopicDeletedError';
  }
}

/**
 * Gives a topic a new name, tidied and cut as an added topic's name is. Fails for a blank name,
 * and with {@link TopicDeletedError} when the topic is gone; nothing is written then.
 * Settings refuses a name another topic has (screens.md §9) before it calls this.
 */
export async function renameTopic(store: UserStore, topicId: string, name: string): Promise<void> {
  const clean = topicName(name);
  const ref = topicRef(store, topicId);
  // Read first, in a transaction, so a topic that is gone is told apart from a write that
  // failed, and a delete that lands meanwhile makes the rename run again and see it.
  await runTransaction(store.db, async (tx) => {
    if (!(await tx.get(ref)).exists()) throw new TopicDeletedError();
    tx.update(ref, { name: clean });
  });
}

const taggedWith = (topicId: string) => where('topicIds', 'array-contains', topicId);

/** How many items have the topic, counted on the server (one read per 1,000 items). */
export async function countTopicItems(store: UserStore, topicId: string): Promise<number> {
  const counted = await getCountFromServer(query(itemsRef(store), taggedWith(topicId)));
  return counted.data().count;
}

/**
 * A topic delete that changed some items but stopped before the end. The topic is still
 * stored, so deleting it again finishes.
 */
export class UnfinishedDeleteError extends Error {
  constructor(options: { cause: unknown }) {
    super('The topic is not fully deleted.', options);
    this.name = 'UnfinishedDeleteError';
  }
}

/** Each item with its cards (at most two), for changes that must land together. */
function withCards(items: QuerySnapshot, cards: QuerySnapshot): DocumentSnapshot[][] {
  const byItem = new Map<string, DocumentSnapshot[]>();
  const add = (itemId: string, doc: DocumentSnapshot) => {
    byItem.set(itemId, [...(byItem.get(itemId) ?? []), doc]);
  };
  for (const item of items.docs) add(item.id, item);
  for (const card of cards.docs) {
    const itemId: unknown = card.get('itemId');
    add(typeof itemId === 'string' ? itemId : card.id, card);
  }
  return [...byItem.values()];
}

/**
 * The items and cards that have the topic, each item with its cards. Read from the server:
 * without a connection, the cache would answer with whatever it holds.
 */
async function taggedGroups(store: UserStore, topicId: string): Promise<DocumentReference[][]> {
  const tagged = taggedWith(topicId);
  const [items, cards] = await Promise.all([
    getDocsFromServer(query(itemsRef(store), tagged)),
    getDocsFromServer(query(cardsRef(store), tagged)),
  ]);
  return withCards(items, cards).map((group) => group.map((doc) => doc.ref));
}

/**
 * Deletes a topic and removes it from every item and card. Tagged documents are changed in
 * batches (batch.ts), because the rules' access calls limit a batch. An item and its cards are
 * always in the same batch, so they never disagree about the topic. The topic itself goes
 * after them, so an interrupted delete can simply be repeated. A delete that changed some
 * items and then stopped fails with {@link UnfinishedDeleteError}; one that changed nothing
 * fails with the original error.
 *
 * Another device may give an item the topic after the tagged items were read: an approval
 * that read the topic before it was deleted. Once the topic is deleted, no transaction can
 * give it again ({@link stillListed}), so the delete then looks once more and removes it from
 * those items too (architecture.md §3, large writes).
 *
 * `onProgress` hears how many of the tagged items have lost the topic: once they are known,
 * then after each batch.
 */
export async function deleteTopic(
  store: UserStore,
  topicId: string,
  onProgress?: (done: number, total: number) => void,
): Promise<void> {
  const untag = (batch: WriteBatch, ref: DocumentReference) =>
    batch.update(ref, { topicIds: arrayRemove(topicId) });
  const groups = await taggedGroups(store, topicId);
  const total = groups.length;
  onProgress?.(0, total);
  let changed = false;
  try {
    await writeInBatches(store, groups, untag, (done) => {
      changed = true;
      onProgress?.(done, total);
    });
    await deleteDoc(topicRef(store, topicId));
  } catch (error) {
    if (changed) throw new UnfinishedDeleteError({ cause: error });
    throw error;
  }
  try {
    await writeInBatches(store, await taggedGroups(store, topicId), untag);
  } catch {
    // The topic is deleted, as asked, and cannot be deleted again. An id left behind names no
    // topic, so no screen shows it, and the item drops it when its topics next change.
  }
}

// The move to one list (ADR 0019) ----------------------------------------------------------

/**
 * True while topics from before the list are stored, so {@link moveToTopicList} has work to
 * do: at the first start, and after an earlier version of the app, still open on another
 * device, made a topic. It follows the same query as {@link topicsStream}, so it reads nothing
 * more.
 */
export function oldTopicsStream(store: UserStore): Source<boolean> {
  return snapshotStream(byName(store), ({ docs }) => {
    const ids = docs.map((topic) => topic.id);
    return !ids.includes(ENGLISH.id) || !ids.every(isListedTopic);
  });
}

/**
 * True when an approved word or grammar rule has no topic. The move leaves none, but an earlier
 * version of the app, still open on another device, can approve one later, and that makes no
 * topic that {@link oldTopicsStream} would show. Reads one item at most.
 */
export async function hasWordWithoutTopic(store: UserStore): Promise<boolean> {
  const words = query(
    itemsRef(store),
    where('status', '==', 'active'),
    where('kind', 'in', ENGLISH_KINDS),
    where('topicIds', '==', []),
    limit(1),
  );
  return !(await getDocsFromServer(words)).empty;
}

/** One change of a stored item or card. */
interface Change {
  ref: DocumentReference;
  data: UpdateData<{ topicIds: string[] }>;
}

/**
 * What an item or a card changes to match the list: an approved word or grammar rule gets
 * English and nothing else, and a question loses what is not on the list. `oldEnglish` are
 * topics an earlier version made with that very name: a question that had one keeps English.
 */
function toList(doc: DocumentSnapshot, oldEnglish: ReadonlySet<unknown>): Change[] {
  const stored: unknown = doc.get('topicIds');
  const ids: unknown[] = Array.isArray(stored) ? stored : [];
  const kind: unknown = doc.get('kind');
  // A capture gets its topic when it is approved. A card has no such field: its item was.
  const approved = doc.get('approvedAt') !== null;
  if (approved && ENGLISH_KINDS.some((english) => english === kind)) {
    if (ids.length === 1 && ids[0] === ENGLISH.id) return [];
    return [{ ref: doc.ref, data: { topicIds: [ENGLISH.id] } }];
  }
  const lost = ids.filter((id) => typeof id !== 'string' || !isListedTopic(id));
  if (lost.length === 0) return [];
  const changes: Change[] = [{ ref: doc.ref, data: { topicIds: arrayRemove(...lost) } }];
  if (lost.some((id) => oldEnglish.has(id))) {
    changes.push({ ref: doc.ref, data: { topicIds: arrayUnion(ENGLISH.id) } });
  }
  return changes;
}

/**
 * Moves what earlier versions stored to the list: every item and its cards (`toList`), then the
 * topics that are not on it are deleted. English itself is stored last, so a move that was cut
 * short starts again and finishes. Moving again changes nothing more.
 *
 * It reads every item and card once. Each change is right whatever else was written meanwhile:
 * a word is English in any case, and a question only loses what is not on the list. So a change
 * the learner makes while it runs is kept.
 */
export async function moveToTopicList(store: UserStore, now: Date): Promise<void> {
  const [topics, items, cards] = await Promise.all([
    getDocsFromServer(topicsRef(store)),
    getDocsFromServer(itemsRef(store)),
    getDocsFromServer(cardsRef(store)),
  ]);
  const old = topics.docs.filter((topic) => !isListedTopic(topic.id));
  const english = topicKey(ENGLISH.name);
  const oldEnglish = new Set(
    old.filter((topic) => topicKey(String(topic.get('name'))) === english).map(({ id }) => id),
  );

  const groups = withCards(items, cards).map((group) =>
    group.flatMap((doc) => toList(doc, oldEnglish)),
  );
  await writeInBatches(store, groups, (batch, { ref, data }) => batch.update(ref, data));
  const deletes = old.map((topic) => [topic.ref]);
  await writeInBatches(store, deletes, (batch, ref) => batch.delete(ref));
  await setDoc(topicRef(store, ENGLISH.id), { name: ENGLISH.name, createdAt: now });
}
