// A .tsx test so it runs with Solid's browser build, as the app does (see prefs.test.tsx).
import { createRoot, createSignal, flush } from 'solid-js';
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import type { UserStore } from '~/data/store';
import { hasWordWithoutTopic, moveToTopicList, oldTopicsStream } from '~/data/topics';
import type { AppServices } from '~/features/context';
import { NOW } from '~/test/cards';
import { startTopicCleanUp } from './topic-clean-up';

// An error with Firestore's code stands in for its own; src/data/errors.test.ts tests the check.
vi.mock('~/data/errors', () => ({
  isUnavailable: (error: unknown) => (error as { code?: unknown }).code === 'unavailable',
}));
vi.mock('~/data/topics', () => ({
  hasWordWithoutTopic: vi.fn(),
  moveToTopicList: vi.fn(),
  oldTopicsStream: vi.fn(),
}));

const STORE = { uid: 'u1' } as UserStore;
const unavailable = Object.assign(new Error('The client is offline.'), { code: 'unavailable' });

/** Starts the clean-up; `report` says whether old topics are stored, as the listener does. */
function setup(connected = true) {
  let report = (_found: boolean) => {};
  vi.mocked(oldTopicsStream).mockImplementation(() => (next) => {
    report = next;
    return () => {};
  });
  const [online, setOnline] = createSignal(connected);
  const app = { store: STORE, now: () => NOW, online } as unknown as AppServices;
  const dispose = createRoot((dispose) => {
    startTopicCleanUp(app);
    return dispose;
  });
  onTestFinished(dispose);
  flush();
  return {
    report: async (found: boolean) => {
      report(found);
      flush();
      await settled();
    },
    setOnline: async (value: boolean) => {
      setOnline(value);
      flush();
      await settled();
    },
  };
}

/** Everything that was started has answered, and has said so. */
const settled = () => new Promise((resolve) => setTimeout(resolve, 0));

let said: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
  vi.resetAllMocks();
  said = vi.spyOn(console, 'error').mockImplementation(() => {});
  vi.mocked(hasWordWithoutTopic).mockResolvedValue(false);
  vi.mocked(moveToTopicList).mockResolvedValue();
});
afterEach(() => {
  said.mockRestore();
});

describe('startTopicCleanUp', () => {
  it('moves the topics when old ones are stored, once per start', async () => {
    const { report } = setup();
    expect(moveToTopicList).not.toHaveBeenCalled();

    await report(true);
    expect(moveToTopicList).toHaveBeenCalledExactlyOnceWith(STORE, NOW);
    await report(false);
    // An earlier version on another device made one more: the next start moves it.
    await report(true);
    expect(moveToTopicList).toHaveBeenCalledOnce();
    expect(said).not.toHaveBeenCalled();
  });

  it('moves a word that an earlier version approved without a topic', async () => {
    vi.mocked(hasWordWithoutTopic).mockResolvedValue(true);
    const { report } = setup();
    await report(false);

    expect(moveToTopicList).toHaveBeenCalledExactlyOnceWith(STORE, NOW);
  });

  it('looks once and moves nothing when everything is on the list', async () => {
    const { report, setOnline } = setup();
    await report(false);
    await setOnline(false);
    await setOnline(true);

    expect(hasWordWithoutTopic).toHaveBeenCalledExactlyOnceWith(STORE);
    expect(moveToTopicList).not.toHaveBeenCalled();
  });

  it('waits for a connection, and tries again when it returns after a failure', async () => {
    vi.mocked(moveToTopicList).mockRejectedValueOnce(unavailable);
    const { report, setOnline } = setup(false);
    await report(true);
    expect(moveToTopicList).not.toHaveBeenCalled();

    await setOnline(true);
    expect(moveToTopicList).toHaveBeenCalledOnce();
    await setOnline(false);
    await setOnline(true);
    expect(moveToTopicList).toHaveBeenCalledTimes(2);
    // Stopping without a connection is expected.
    expect(said).not.toHaveBeenCalled();
  });

  it('reports a failure that is not the connection’s', async () => {
    const failure = new Error('permission-denied');
    vi.mocked(moveToTopicList).mockRejectedValueOnce(failure);
    const { report } = setup();
    await report(true);

    expect(said).toHaveBeenCalledExactlyOnceWith('Orbit:', failure);
  });

  it('does not start again while it runs', async () => {
    vi.mocked(moveToTopicList).mockReturnValue(new Promise(() => {}));
    const { report, setOnline } = setup();
    await report(true);
    await setOnline(false);
    await setOnline(true);

    expect(moveToTopicList).toHaveBeenCalledOnce();
  });
});
