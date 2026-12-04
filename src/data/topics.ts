import {
  arrayRemove,
  doc,
  getDocs,
  orderBy,
  query,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { LIMITS } from '~/domain/model';
import { queryStream, type Source } from './live';
import { parseTopic, type Topic } from './schemas';
import { cardsRef, itemsRef, topicRef, topicsRef, type UserStore } from './store';

/** All topics, by name. */
export function topicsStream(store: UserStore): Source<Topic[]> {
  return queryStream(query(topicsRef(store), orderBy('name')), parseTopic);
}

const topicName = (name: string) => name.trim().replace(/\s+/g, ' ').slice(0, LIMITS.topicName);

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

export function renameTopic(store: UserStore, topicId: string, name: string): Promise<void> {
  return updateDoc(topicRef(store, topicId), { name: topicName(name) });
}

/** Firestore's limit on writes in one batch. */
const BATCH_LIMIT = 500;

/**
 * Deletes a topic and removes it from every item and card. Very large topics take several
 * batches; the topic itself goes last, so an interrupted delete can simply be repeated.
 */
export async function deleteTopic(store: UserStore, topicId: string): Promise<void> {
  const tagged = where('topicIds', 'array-contains', topicId);
  const [items, cards] = await Promise.all([
    getDocs(query(itemsRef(store), tagged)),
    getDocs(query(cardsRef(store), tagged)),
  ]);
  const refs = [...items.docs, ...cards.docs].map((snapshot) => snapshot.ref);
  for (let start = 0; start < refs.length; start += BATCH_LIMIT) {
    const batch = writeBatch(store.db);
    for (const ref of refs.slice(start, start + BATCH_LIMIT)) {
      batch.update(ref, { topicIds: arrayRemove(topicId) });
    }
    await batch.commit();
  }
  const batch = writeBatch(store.db);
  batch.delete(topicRef(store, topicId));
  await batch.commit();
}
