import { flush, Loading } from 'solid-js';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AiClient } from '~/ai/client';
import { sendAction } from '~/data/actions';
import { signOut } from '~/data/auth';
import { dueCardsStream, newCardsStream } from '~/data/cards';
import { firestoreServer } from '~/data/connection';
import type { Services } from '~/data/firebase';
import { inboxStream } from '~/data/items';
import type { Source } from '~/data/live';
import type { Topic } from '~/data/schemas';
import { settingsStream } from '~/data/settings';
import { topicsStream } from '~/data/topics';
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
vi.mock('~/data/auth', () => ({ signOut: vi.fn() }));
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

const topic = (name: string): Topic => ({ id: name, name });

const SERVER = vi.hoisted(() => ({ follow: () => () => {}, reconnect: () => {} }));
const unfollow = vi.fn();
let online = true;
const connection: Connection = { online: () => online, follow: vi.fn(() => unfollow) };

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

let device: DeviceStore;

beforeEach(() => {
  online = true;
  answers.length = 0;
  device = memoryDevice();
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
      openItem: () => {},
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

  it('signs out only when nothing would be lost, or when the learner wants to anyway', async () => {
    vi.mocked(sendAction).mockReturnValue(new Promise(() => {}));
    online = false;
    const { app } = setup();
    for (const itemId of ['a', 'b']) void app.save({ kind: 'discard', itemId, title: itemId });
    flush();
    expect(app.unsaved()).toBe(2);

    await expect(app.signOut()).rejects.toEqual(new UnsavedError(2));
    expect(signOut).not.toHaveBeenCalled();
    await app.signOut(true);
    expect(signOut).toHaveBeenCalledOnce();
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
