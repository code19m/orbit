import {
  doc,
  type Firestore,
  getDocFromServer,
  getDocsFromServer,
  orderBy,
  query,
  where,
  writeBatch,
} from 'firebase/firestore';
import { beforeEach } from 'vitest';
import { readDoc } from '~/data/convert';
import { type Capture, captureItem, newItemId } from '~/data/items';
import type { Source } from '~/data/live';
import { type Card, parseCard, parseItem, parseReview } from '~/data/schemas';
import { cardsRef, itemRef, reviewsRef, topicRef, topicsRef, type UserStore } from '~/data/store';
import type { Template } from '~/domain/model';
import { createSchedulers } from '~/domain/scheduler';
import { allowlist, useRulesEnv } from '../env';
import { NOW } from '../fixtures';

/**
 * A signed-in, allowlisted learner "alice" whose writes go through the real security rules,
 * so every repository test also proves that the rules accept what the data layer writes.
 */
export function useStore() {
  const env = useRulesEnv();
  let store: UserStore | undefined;
  beforeEach(async () => {
    await allowlist(env(), 'alice');
    // The test context returns the compat Firestore type; the modular API accepts it at runtime.
    // Settings as in production (src/data/firebase.ts): undefined optional fields are left out.
    const db = env()
      .authenticatedContext('alice')
      .firestore({ ignoreUndefinedProperties: true }) as unknown as Firestore;
    store = { db, uid: 'alice' };
  });
  return {
    env,
    store: () => {
      if (!store) throw new Error('The store is not ready');
      return store;
    },
    schedulers: createSchedulers(),
    /** Stores documents under users/alice as earlier valid writes would have, rules off. */
    seed: (docs: Record<string, Record<string, unknown>>) =>
      env().withSecurityRulesDisabled(async (ctx) => {
        const db = ctx.firestore();
        const batch = writeBatch(db);
        for (const [path, data] of Object.entries(docs)) {
          batch.set(doc(db, `users/alice/${path}`), data);
        }
        await batch.commit();
      }),
  };
}

/** Saves a capture under a new id, which it returns. */
export async function captureNew(store: UserStore, capture: Capture, now: Date): Promise<string> {
  const itemId = newItemId(store);
  await captureItem(store, itemId, capture, now);
  return itemId;
}

/** The first value from a source that passes `accept`; the subscription then ends. */
export function nextValue<T>(source: Source<T>, accept: (value: T) => boolean = () => true) {
  return new Promise<T>((resolve, reject) => {
    let settled = false;
    const stop = source((value) => {
      if (settled || !accept(value)) return;
      settled = true;
      queueMicrotask(() => stop());
      resolve(value);
    }, reject);
  });
}

/**
 * Reads from the server, not the local cache. Transactions do not update the cache, so a new
 * listener may first report the state from before one; tests check the stored state instead.
 */
export async function storedItem(store: UserStore, itemId: string) {
  return readDoc(await getDocFromServer(itemRef(store, itemId)), parseItem);
}

/** A stored field of a document under the learner's data, read from the server. */
export async function storedField(store: UserStore, path: string, field: string): Promise<unknown> {
  return (await getDocFromServer(doc(store.db, `users/${store.uid}/${path}`))).get(field);
}

/**
 * Stores topics with these ids, named "Topic <id>". An item gets only topics that exist, so a
 * test that chooses topics by id stores them first.
 */
export async function storeTopics(store: UserStore, ids: readonly string[]) {
  const batch = writeBatch(store.db);
  for (const id of ids) batch.set(topicRef(store, id), { name: `Topic ${id}`, createdAt: NOW });
  await batch.commit();
}

/** The ids of the learner's stored topics, sorted. */
export async function storedTopicIds(store: UserStore): Promise<string[]> {
  return (await getDocsFromServer(topicsRef(store))).docs.map((topic) => topic.id).sort();
}

/** An item's stored cards by template. */
export async function storedCards(store: UserStore, itemId: string) {
  const snapshot = await getDocsFromServer(query(cardsRef(store), where('itemId', '==', itemId)));
  const cards = snapshot.docs.flatMap((card) => readDoc(card, parseCard) ?? []);
  return Object.fromEntries(cards.map((card) => [card.template, card])) as Partial<
    Record<Template, Card>
  >;
}

/** The learner's stored review log, oldest first. */
export async function storedReviews(store: UserStore) {
  const snapshot = await getDocsFromServer(query(reviewsRef(store), orderBy('reviewedAt')));
  return snapshot.docs.flatMap((review) => readDoc(review, parseReview) ?? []);
}
