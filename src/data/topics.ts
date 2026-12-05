import {
  arrayRemove,
  type DocumentReference,
  deleteDoc,
  doc,
  getCountFromServer,
  getDocs,
  orderBy,
  query,
  type Transaction,
  updateDoc,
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
 * Topic ids for names, inside the caller's transaction: a known topic with the same name, as
 * {@link findTopic} finds it, or a new topic with an id made on this device. The new topics
 * are written only if the transaction commits. Call it after the transaction's reads. Fails
 * for a blank name.
 */
export function topicIdsIn(
  tx: Transaction,
  store: UserStore,
  known: readonly Topic[],
  names: readonly string[],
  now: Date,
): string[] {
  const topics = [...known];
  return names.map((name) => {
    const clean = topicName(name);
    const existing = findTopic(topics, clean);
    if (existing) return existing.id;
    const ref = doc(topicsRef(store));
    tx.set(ref, { name: clean, createdAt: now });
    topics.push({ id: ref.id, name: clean, createdAt: now });
    return ref.id;
  });
}

/**
 * Gives a topic a new name, tidied and cut as a new topic's name is. Fails for a blank name.
 * Settings refuses a name another topic has (screens.md §9) before it calls this.
 */
export async function renameTopic(store: UserStore, topicId: string, name: string): Promise<void> {
  await updateDoc(topicRef(store, topicId), { name: topicName(name) });
}

const taggedWith = (topicId: string) => where('topicIds', 'array-contains', topicId);

/** How many items have the topic, counted on the server (one read per 1,000 items). */
export async function countTopicItems(store: UserStore, topicId: string): Promise<number> {
  const counted = await getCountFromServer(query(itemsRef(store), taggedWith(topicId)));
  return counted.data().count;
}

/**
 * Deletes a topic and removes it from every item and card. Tagged documents are changed in
 * batches (batch.ts), because the rules' access calls limit a batch. An item and its cards
 * (at most two) are always in the same batch, so they never disagree about the topic. The
 * topic itself goes last, so an interrupted delete can simply be repeated.
 *
 * `onProgress` hears how many of the tagged items have lost the topic: once they are known,
 * then after each batch.
 */
export async function deleteTopic(
  store: UserStore,
  topicId: string,
  onProgress?: (done: number, total: number) => void,
): Promise<void> {
  const tagged = taggedWith(topicId);
  const [items, cards] = await Promise.all([
    getDocs(query(itemsRef(store), tagged)),
    getDocs(query(cardsRef(store), tagged)),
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
  const total = byItem.size;
  onProgress?.(0, total);
  await writeInBatches(
    store,
    [...byItem.values()],
    (batch, ref) => batch.update(ref, { topicIds: arrayRemove(topicId) }),
    (done) => onProgress?.(done, total),
  );
  await deleteDoc(topicRef(store, topicId));
}
