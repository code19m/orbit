import { flush, Loading } from 'solid-js';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AiClient } from '~/ai/client';
import { sendAction } from '~/data/actions';
import { signOut, validToken } from '~/data/auth';
import { dueCardsStream, newCardsStream } from '~/data/cards';
import { firestoreServer } from '~/data/connection';
import type { Services } from '~/data/firebase';
import { inboxStream } from '~/data/items';
import type { Source } from '~/data/live';
import type { Topic } from '~/data/schemas';
import { settingsStream } from '~/data/settings';
import { topicsStream } from '~/data/topics';
import { createSchedulers } from '~/domain/scheduler';
import { DEFAULT_SETTINGS } from '~/domain/settings';
import { UnsavedError } from '~/features/context';
import type { Connection, DevicePrefs, DeviceStore } from '~/platform';
import { memoryDevice } from '~/test/device';
import { renderTest } from '~/test/render';
import { createAppServices, type SignedInServices } from './services';

vi.mock('~/data/actions', async (original) => ({
  ...(await original<typeof import('~/data/actions')>()),
  sendAction: vi.fn(),
}));
vi.mock('~/data/auth', () => ({ signOut: vi.fn(), validToken: vi.fn(async () => {}) }));
vi.mock('~/data/cards', async (original) => ({
  ...(await original<typeof import('~/data/cards')>()),
  dueCardsStream: vi.fn(),
  newCardsStream: vi.fn(),
}));
vi.mock('~/data/connection', () => ({ firestoreServer: vi.fn(() => SERVER) }));
vi.mock('~/data/items', async (original) => ({
  ...(await original<typeof import('~/data/items')>()),
  inboxStream: vi.fn(),
}));
vi.mock('~/data/settings', async (original) => ({
  ...(await original<typeof import('~/data/settings')>()),
  settingsStream: vi.fn(),
}));
vi.mock('~/data/topics', async (original) => ({
  ...(await original<typeof import('~/data/topics')>()),
  topicsStream: vi.fn(),
}));
vi.mock('~/domain/scheduler', async (original) => {
  const scheduler = await original<typeof import('~/domain/scheduler')>();
  return { ...scheduler, createSchedulers: vi.fn(scheduler.createSchedulers) };
});

const topic = (name: string): Topic => ({ id: name, name });

const SERVER = vi.hoisted(() => ({ follow: () => () => {}, reconnect: () => {} }));
const unfollow = vi.fn();
let online = true;
const connection: Connection = {
  online: () => online,
  stuck: () => false,
  follow: vi.fn(() => unfollow),
};

/** What the server answers with, once each list is asked for. */
const answers: (() => void)[] = [];
/** A list that waits for the test, then brings `value`. */
const waits =
  <T,>(value: T) =>
  (): Source<T> =>
  (next) => {
    answers.push(() => next(value));
    return () => {};
  };

let values: Map<string, unknown>;
let device: DeviceStore;

beforeEach(() => {
  online = true;
  answers.length = 0;
  values = new Map();
  device = memoryDevice(values);
  vi.mocked(settingsStream).mockImplementation(waits(DEFAULT_SETTINGS));
  vi.mocked(topicsStream).mockImplementation(waits([topic('new')]));
  vi.mocked(inboxStream).mockImplementation(waits([]));
  vi.mocked(dueCardsStream).mockImplementation(waits([]));
  vi.mocked(newCardsStream).mockImplementation(waits([]));
});

/** Renders the topics as they arrive, and whether every list is from the server. */
function setup() {
  let app!: SignedInServices;
  const { unmount } = renderTest(() => {
    app = createAppServices({
      firebase: { device } as Services,
      uid: 'u1',
      account: () => ({ uid: 'u1', name: null, email: null, photoUrl: null }),
      connection,
      prefs: {} as DevicePrefs,
      ai: {} as AiClient,
      showTheme: () => {},
      openInbox: () => {},
    });
    const { topics, whenSynced } = app;
    return (
      <>
        <Loading fallback={<p>No topics yet</p>}>
          <p>
            {topics()
              .map(({ name }) => name)
              .join()}
          </p>
        </Loading>
        <Loading fallback={<p>Not synced</p>}>
          <p>{whenSynced() && 'Synced'}</p>
        </Loading>
      </>
    );
  });
  return { app, unmount };
}

const settled = async () => {
  await new Promise((done) => setTimeout(done));
  flush();
};
const shown = () => [...document.querySelectorAll('p')].map((line) => line.textContent);

describe('createAppServices', () => {
  it('asks Firestore whether there is a connection, as long as the account is signed in', () => {
    const { unmount } = setup();
    expect(firestoreServer).toHaveBeenCalledWith(expect.objectContaining({ uid: 'u1' }));
    expect(connection.follow).toHaveBeenCalledWith(SERVER);
    expect(unfollow).not.toHaveBeenCalled();
    unmount();
    expect(unfollow).toHaveBeenCalledOnce();
  });

  describe('signOut', () => {
    const kept = () => [...values.keys()].filter((key) => key.startsWith('outbox/u1/'));
    const save = (app: SignedInServices, itemId: string) =>
      void app.save({ kind: 'discard', itemId, title: itemId });

    beforeEach(() => {
      vi.mocked(signOut).mockReset().mockResolvedValue();
      vi.mocked(sendAction).mockReset().mockResolvedValue([]);
      vi.mocked(validToken).mockReset().mockResolvedValue();
    });

    it('waits until everything is saved, also what another tab has added', async () => {
      const { app } = setup();
      save(app, 'a');
      const at = new Date();
      const action = { kind: 'discard', itemId: 'b', title: 'b' };
      await device.write('outbox/u1/b', { id: 'b', at, action });
      await app.signOut();
      const sent = vi.mocked(sendAction).mock.calls.map(([, entry]) => entry.action);
      expect(sent).toMatchObject([{ itemId: 'a' }, { itemId: 'b' }]);
      expect(signOut).toHaveBeenCalledOnce();
    });

    it('stops when changes would be lost', async () => {
      vi.mocked(sendAction).mockReturnValue(new Promise(() => {}));
      online = false;
      const { app } = setup();
      for (const itemId of ['a', 'b']) save(app, itemId);
      flush();
      expect(app.saves.unsaved()).toBe(2);
      await expect(app.signOut()).rejects.toEqual(new UnsavedError(2));
      expect(signOut).not.toHaveBeenCalled();
      expect(kept()).toHaveLength(2);
    });

    it('removes the changes when the learner signs out anyway, and only once that worked', async () => {
      vi.mocked(sendAction).mockReturnValue(new Promise(() => {}));
      const { app } = setup();
      save(app, 'a');
      vi.mocked(signOut).mockRejectedValueOnce(new Error('No.'));
      await expect(app.signOut(true)).rejects.toThrow('No.');
      expect(kept()).toHaveLength(1);
      await app.signOut(true);
      expect(kept()).toEqual([]);
    });
  });

  it('saves nothing before the session has a valid token', async () => {
    vi.mocked(sendAction).mockReset().mockResolvedValue([]);
    let restore = () => {};
    vi.mocked(validToken)
      .mockReset()
      .mockReturnValueOnce(
        new Promise((done) => {
          restore = done;
        }),
      );
    const { app } = setup();
    const saved = app.save({ kind: 'discard', itemId: 'a', title: 'a' });
    await settled();
    expect(sendAction).not.toHaveBeenCalled();
    restore();
    expect(await saved).toBe(true);
    expect(sendAction).toHaveBeenCalledOnce();
  });

  it('loads the schedulers again for a change when they did not load for the screens', async () => {
    const failed = new TypeError('Failed to fetch dynamically imported module');
    const broken = { ...createSchedulers(), ready: () => Promise.reject(failed) };
    vi.mocked(createSchedulers).mockReturnValueOnce(broken);
    vi.mocked(sendAction)
      .mockReset()
      .mockImplementation(async (_store, _entry, schedulers) => {
        await schedulers();
        return [];
      });
    const { app } = setup();
    await settled();
    const { retention } = DEFAULT_SETTINGS;
    expect(await app.save({ kind: 'restore', itemId: 'a', retention })).toBe(true);
    expect(sendAction).toHaveBeenCalledOnce();
  });

  it('is synced once every list has come from the server', async () => {
    setup();
    for (const answer of answers.slice(0, -1)) {
      answer();
      await settled();
      expect(shown()).toContain('Not synced');
    }
    answers.at(-1)?.();
    await settled();
    expect(shown()).toEqual(['new', 'Synced']);
  });

  it('shows what this device saw last, which is not synced', async () => {
    await device.write('u1/topics', { value: [topic('old')], until: null });
    setup();
    await settled();
    expect(shown()).toEqual(['old', 'Not synced']);

    for (const answer of answers) answer();
    await settled();
    expect(shown()).toEqual(['new', 'Synced']);
  });

  it('is not synced while every list is still a copy', async () => {
    await device.write('u1/settings', { value: DEFAULT_SETTINGS, until: null });
    await device.write('u1/topics', { value: [topic('old')], until: null });
    for (const list of ['inbox', 'due', 'fresh']) {
      await device.write(`u1/${list}`, { value: [], until: null });
    }
    const { app } = setup();
    await settled();
    expect(app.synced()).toBe(false);

    for (const answer of answers) answer();
    await settled();
    expect(app.synced()).toBe(true);
  });

  it('follows the cards due by the end of tomorrow, so that the copy lasts a day', async () => {
    vi.useFakeTimers({ now: new Date(2026, 11, 24, 9), toFake: ['Date'] });
    try {
      setup();
      const horizon = vi.mocked(dueCardsStream).mock.calls[0]?.[1];
      expect(horizon).toEqual(new Date(2026, 11, 26));
      for (const answer of answers) answer();
      await settled();
      expect(await device.read('u1/due')).toMatchObject({ until: horizon });
    } finally {
      vi.useRealTimers();
    }
  });
});
