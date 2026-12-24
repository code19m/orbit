import { disableNetwork, enableNetwork, type Firestore, onSnapshot } from 'firebase/firestore';
import { describe, expect, it } from 'vitest';
import { captureMany, inboxStream, itemStream } from '~/data/items';
import type { Source } from '~/data/live';
import { settingsStream, updateSettings } from '~/data/settings';
import { type UserStore, userRef } from '~/data/store';
import { DEFAULT_SETTINGS, type Settings } from '~/domain/settings';
import { NOW } from '../fixtures';
import { nextValue, useStore } from './store';

const { env, store } = useStore();
const later = (minutes: number) => new Date(NOW.getTime() + minutes * 60_000);
/** A plain write, which this device's own listeners show at once. */
const capture = async (text: string, at: Date, device = store()) =>
  (await captureMany(device, [text], at))[0] as string;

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
      const inbox = await nextValue(inboxStream(store()));
      expect(inbox.map((item) => item.id)).toEqual([first, second]);
    } finally {
      held.stop();
    }
  });

  it('pass on a new list only when documents change, not when a write is confirmed', async () => {
    const inbox = await follow(inboxStream(store()));
    const ids = () => inbox.values.map((items) => items.map((item) => item.id));
    const first = await capture('regard', NOW);
    const second = await capture('regardless', later(1));
    await until(() => ids().at(-1)?.at(-1) === second);
    // A later write gives a metadata-only snapshot for the second one time to arrive.
    const third = await capture('put off', later(2));
    await until(() => ids().at(-1)?.at(-1) === third);
    inbox.stop();
    expect(ids()).toEqual([[], [first], [first, second], [first, second, third]]);
  });
});

describe('the settings listener', () => {
  it('waits for the server, so a start without a connection never shows the defaults', async () => {
    await updateSettings(store(), { theme: 'dark', translationLanguages: ['de'] }, NOW);
    // The laptop's cache does not hold the settings, and it starts without a connection.
    const laptop = otherDevice();
    await disableNetwork(laptop.db);
    const values: Settings[] = [];
    const errors: unknown[] = [];
    const stop = settingsStream(laptop)(
      (value) => values.push(value),
      (error) => errors.push(error),
    );
    try {
      // Firestore answers from its cache once it knows it is offline: the defaults.
      const cached = await new Promise<boolean>((resolve) => {
        const stopCached = onSnapshot(userRef(laptop), (snapshot) => {
          stopCached();
          resolve(snapshot.metadata.fromCache && !snapshot.exists());
        });
      });
      expect(cached).toBe(true);
      expect(values).toEqual([]);

      await enableNetwork(laptop.db);
      await until(() => values.length > 0);
      expect(values).toEqual([
        { ...DEFAULT_SETTINGS, theme: 'dark', translationLanguages: ['de'] },
      ]);
      expect(errors).toEqual([]);
    } finally {
      stop();
    }
  });

  it('passes on new settings only when they change, not when a write is confirmed', async () => {
    const settings = await follow(settingsStream(store()));
    await updateSettings(store(), { theme: 'dark' }, NOW);
    await until(() => settings.values.at(-1)?.theme === 'dark');
    // A later write gives a metadata-only snapshot for the one before time to arrive.
    await updateSettings(store(), { accent: 'uk' }, later(1));
    await until(() => settings.values.at(-1)?.accent === 'uk');
    await updateSettings(store(), { speechRate: 1.2 }, later(2));
    await until(() => settings.values.at(-1)?.speechRate === 1.2);
    settings.stop();
    expect(
      settings.values.map(({ theme, accent, speechRate }) => [theme, accent, speechRate]),
    ).toEqual([
      ['system', 'us', 1],
      ['dark', 'us', 1],
      ['dark', 'uk', 1],
      ['dark', 'uk', 1.2],
    ]);
  });
});
