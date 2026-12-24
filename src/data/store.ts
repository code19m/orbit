import { collection, doc, type Firestore } from 'firebase/firestore';
import type { Template } from '~/domain/model';

/** One learner's data: every repository function takes it first. */
export interface UserStore {
  db: Firestore;
  uid: string;
}

export const userRef = (store: UserStore) => doc(store.db, 'users', store.uid);

/** The learner's entry on the allowlist (ADR 0009). They may read it, also when there is none. */
export const accessRef = (store: UserStore) => doc(store.db, 'access', store.uid);

export const itemsRef = (store: UserStore) => collection(store.db, 'users', store.uid, 'items');
export const itemRef = (store: UserStore, itemId: string) => doc(itemsRef(store), itemId);

export const cardsRef = (store: UserStore) => collection(store.db, 'users', store.uid, 'cards');

/**
 * Card ids are derived from the item and template, so approving twice cannot create duplicate
 * cards, and an item's cards are found without a query. The id also seeds the interval fuzz.
 */
export const cardId = (itemId: string, template: Template) => `${itemId}-${template}`;
export const cardRef = (store: UserStore, itemId: string, template: Template) =>
  doc(cardsRef(store), cardId(itemId, template));

export const reviewsRef = (store: UserStore) => collection(store.db, 'users', store.uid, 'reviews');

export const topicsRef = (store: UserStore) => collection(store.db, 'users', store.uid, 'topics');
export const topicRef = (store: UserStore, topicId: string) => doc(topicsRef(store), topicId);
