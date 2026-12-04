import {
  arrayRemove,
  type DocumentReference,
  deleteDoc,
  doc,
  getDocs,
  orderBy,
  query,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import { LIMITS } from '~/domain/model';
import { cutText } from '~/domain/text';
import { writeInBatches } from './batch';
import { queryStream, type Source } from './live';
import { parseTopic, type Topic } from './schemas';
import { cardsRef, itemsRef, topicRef, topicsRef, type UserStore } from './store';

/** All topics, by name. */
export function topicsStream(store: UserStore): Source<Topic[]> {
  return queryStream(query(topicsRef(store), orderBy('name')), parseTopic);
}

/** A topic name with spaces tidied, cut to the limit. Fails for a blank name. */
function topicName(name: string): string {
  const clean = cutText(name.trim().replace(/\s+/g, ' '), LIMITS.topicName).trim();
  if (clean === '') throw new Error('A topic needs a name.');
  return clean;
}

/**
 * Finds a topic by name, ignoring case, or creates it. The AI suggests names; this keeps
 * "LLMs" and "llms" from becoming two topics.
 */
export async function ensureTopic(
  store: UserStore,
  topics: readonly Topic[],
  name: string,
  now: Date,
): Promise<string> {
  const clean = topicName(name);
  const existing = topics.find((topic) => topic.name.toLowerCase() === clean.toLowerCase());
  if (existing) return existing.id;
  const ref = doc(topicsRef(store));
  await setDoc(ref, { name: clean, createdAt: now });
  return ref.id;
}

export async function renameTopic(store: UserStore, topicId: string, name: string): Promise<void> {
  await updateDoc(topicRef(store, topicId), { name: topicName(name) });
}

/**
 * Deletes a topic and removes it from every item and card. Tagged documents are changed in
 * batches (batch.ts), because the rules' access calls limit a batch. An item and its cards
 * (at most two) are always in the same batch, so they never disagree about the topic. The
 * topic itself goes last, so an interrupted delete can simply be repeated.
 */
export async function deleteTopic(store: UserStore, topicId: string): Promise<void> {
  const tagged = where('topicIds', 'array-contains', topicId);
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
  await writeInBatches(store, [...byItem.values()], (batch, ref) =>
    batch.update(ref, { topicIds: arrayRemove(topicId) }),
  );
  await deleteDoc(topicRef(store, topicId));
}
