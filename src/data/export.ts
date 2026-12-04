import { type CollectionReference, getDoc, getDocs } from 'firebase/firestore';
import { toDates } from './convert';
import { cardsRef, itemsRef, reviewsRef, topicsRef, type UserStore, userRef } from './store';

/** The export's format version; raise it when the shape changes. */
export const EXPORT_VERSION = 1;

/**
 * Everything the learner stored, as plain JSON-ready data with dates as Date objects
 * (JSON.stringify writes them as ISO strings). Documents are exported as stored, damaged ones
 * included, so nothing is lost.
 */
export async function exportData(store: UserStore, now: Date) {
  const all = async (ref: CollectionReference) =>
    (await getDocs(ref)).docs.map((snapshot) => ({
      id: snapshot.id,
      ...(toDates(snapshot.data()) as Record<string, unknown>),
    }));
  const [user, items, cards, reviews, topics] = await Promise.all([
    getDoc(userRef(store)),
    all(itemsRef(store)),
    all(cardsRef(store)),
    all(reviewsRef(store)),
    all(topicsRef(store)),
  ]);
  return {
    app: 'orbit',
    version: EXPORT_VERSION,
    exportedAt: now,
    settings: toDates(user.data()?.settings ?? {}),
    topics,
    items,
    cards,
    reviews,
  };
}
