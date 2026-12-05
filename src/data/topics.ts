import {
  arrayRemove,
  type DocumentReference,
  deleteDoc,
  doc,
  getCountFromServer,
  getDocsFromServer,
  orderBy,
  query,
  runTransaction,
  type Transaction,
  type WriteBatch,
  where,
} from 'firebase/firestore';
import { LIMITS } from '~/domain/model';
import { cutText } from '~/domain/text';
import { tidyTopicName, topicKey } from '~/domain/topics';
import { writeInBatches } from './batch';
import { queryStream, type Source } from './live';
import { parseTopic, type Topic } from './schemas';
import { cardsRef, itemsRef, topicRef, topicsRef, type UserStore } from './store';

/** All topics, by name. */
export function topicsStream(store: UserStore): Source<Topic[]> {
  return queryStream(query(topicsRef(store), orderBy('name')), parseTopic);
}

/** A topic name tidied (domain/topics.ts), cut to the limit. Fails for a blank name. */
function topicName(name: string): string {
  const clean = cutText(tidyTopicName(name), LIMITS.topicName).trim();
  if (clean === '') throw new Error('A topic needs a name.');
  return clean;
}

/** The topic with this name, ignoring case, Unicode form and the kind of apostrophe. */
function findTopic(topics: readonly Topic[], name: string): Topic | undefined {
  const key = topicKey(name);
  return topics.find((topic) => topicKey(topic.name) === key);
}

/**
 * Topic ids for an item, inside the caller's transaction. `ids` are topics the learner chose;
 * `names` are topics by name, such as the AI's suggestions or a name the learner typed. A name
 * uses the known topic with the same name, as {@link findTopic} finds it, or becomes a new
 * topic with an id made on this device, written only if the transaction commits.
 *
 * Both come from the list on screen, which may be old, so every topic they name is read in
 * the transaction: a chosen topic that was deleted is dropped, and a name whose topic was
 * deleted becomes a new topic. When a topic is deleted after this read, the commit fails and
 * Firestore runs the transaction again, so an item never gets the id of a deleted topic
 * ({@link deleteTopic}). Call it after the transaction's other reads, before its writes.
 * Fails for a blank name.
 */
export async function topicIdsIn(
  tx: Transaction,
  store: UserStore,
  chosen: { ids: readonly string[]; names: readonly string[]; known: readonly Topic[] },
  now: Date,
): Promise<string[]> {
  const names = chosen.names.map(topicName);
  const matched = names.flatMap((name) => findTopic(chosen.known, name)?.id ?? []);
  const named = [...new Set([...chosen.ids, ...matched])];
  const read = await Promise.all(named.map((id) => tx.get(topicRef(store, id))));
  const stored = new Set(named.filter((_, index) => read[index]?.exists()));
  // Writes from here.
  const topics = chosen.known.filter((topic) => stored.has(topic.id));
  const fromNames = names.map((name) => {
    const existing = findTopic(topics, name);
    if (existing) return existing.id;
    const ref = doc(topicsRef(store));
    tx.set(ref, { name, createdAt: now });
    topics.push({ id: ref.id, name, createdAt: now });
    return ref.id;
  });
  return [...chosen.ids.filter((id) => stored.has(id)), ...fromNames];
}

/** The topic is no longer stored: it was deleted, for example on another device. */
export class TopicDeletedError extends Error {
  constructor() {
    super('The topic was deleted.');
    this.name = 'TopicDeletedError';
  }
}

/**
 * Gives a topic a new name, tidied and cut as a new topic's name is. Fails for a blank name,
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

/**
 * The items and cards that have the topic, each item with its cards (at most two). Read from
 * the server: without a connection, the cache would answer with whatever it holds.
 */
async function taggedGroups(store: UserStore, topicId: string): Promise<DocumentReference[][]> {
  const tagged = taggedWith(topicId);
  const [items, cards] = await Promise.all([
    getDocsFromServer(query(itemsRef(store), tagged)),
    getDocsFromServer(query(cardsRef(store), tagged)),
  ]);
  const byItem = new Map<string, DocumentReference[]>();
  const add = (itemId: string, ref: DocumentReference) => {
    byItem.set(itemId, [...(byItem.get(itemId) ?? []), ref]);
  };
  for (const item of items.docs) add(item.id, item.ref);
  for (const card of cards.docs) {
    const itemId: unknown = card.get('itemId');
    add(typeof itemId === 'string' ? itemId : card.id, card.ref);
  }
  return [...byItem.values()];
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
 * give it again ({@link topicIdsIn}), so the delete then looks once more and removes it from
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
