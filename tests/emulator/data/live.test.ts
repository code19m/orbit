import type { Firestore } from 'firebase/firestore';
import { describe, expect, it } from 'vitest';
import { captureItem, itemStream, itemsStream } from '~/data/items';
import type { Source } from '~/data/live';
import type { UserStore } from '~/data/store';
import { NOW } from '../fixtures';
import { nextValue, useStore } from './store';

const { env, store } = useStore();
const later = (minutes: number) => new Date(NOW.getTime() + minutes * 60_000);
const capture = (text: string, at: Date, device = store()) =>
  captureItem(device, { text, source: 'text' }, at);

/** The same learner on a second device, with its own local cache. */
function otherDevice(): UserStore {
  const db = env().authenticatedContext('alice').firestore({ ignoreUndefinedProperties: true });
  return { db: db as unknown as Firestore, uid: 'alice' };
}

/** Follows a source until the returned function is called; resolves at the first value. */
function follow<T>(source: Source<T>) {
  const values: T[] = [];
  return new Promise<{ values: T[]; stop: () => void }>((resolve, reject) => {
    const stop = source((value) => {
      values.push(value);
      if (values.length === 1) resolve({ values, stop });
    }, reject);
  });
}

async function until(condition: () => boolean) {
  while (!condition()) await new Promise((resolve) => setTimeout(resolve, 20));
}

describe('list listeners', () => {
  it('start with the full list, even when the local cache holds only part of it', async () => {
    // Saved on the phone, so the laptop's cache holds neither item.
    const phone = otherDevice();
    const first = await capture('regard', NOW, phone);
    const second = await capture('regardless', later(1), phone);
    // On the laptop, another listener keeps one of the two items in the local cache.
    const held = await follow(itemStream(store(), first));
    try {
      const inbox = await nextValue(itemsStream(store(), 'inbox'));
      expect(inbox.map((item) => item.id)).toEqual([second, first]);
    } finally {
      held.stop();
    }
  });

  it('pass on a new list only when documents change, not when a write is confirmed', async () => {
    const inbox = await follow(itemsStream(store(), 'inbox'));
    const ids = () => inbox.values.map((items) => items.map((item) => item.id));
    const first = await capture('regard', NOW);
    const second = await capture('regardless', later(1));
    await until(() => ids().at(-1)?.[0] === second);
    // A later write gives a metadata-only snapshot for the second one time to arrive.
    const third = await capture('put off', later(2));
    await until(() => ids().at(-1)?.[0] === third);
    inbox.stop();
    expect(ids()).toEqual([[], [first], [second, first], [third, second, first]]);
  });
});
