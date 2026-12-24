// A .tsx test so it runs with Solid's browser build, as the app does (see prefs.test.tsx).
import { createRoot, createSignal, flush } from 'solid-js';
import { beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import type { UserStore } from '~/data/store';
import { moveToTopicList, oldTopicsStream } from '~/data/topics';
import type { AppServices } from '~/features/context';
import { NOW } from '~/test/cards';
import { startTopicCleanUp } from './topic-clean-up';

vi.mock('~/data/topics', () => ({ moveToTopicList: vi.fn(), oldTopicsStream: vi.fn() }));

const STORE = { uid: 'u1' } as UserStore;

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
    report: (found: boolean) => {
      report(found);
      flush();
    },
    setOnline: (value: boolean) => {
      setOnline(value);
      flush();
    },
  };
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(moveToTopicList).mockResolvedValue();
});

describe('startTopicCleanUp', () => {
  it('moves the topics once when old ones are stored, and never when there are none', async () => {
    const { report } = setup();
    expect(moveToTopicList).not.toHaveBeenCalled();
    report(false);
    expect(moveToTopicList).not.toHaveBeenCalled();

    report(true);
    await vi.waitFor(() => expect(moveToTopicList).toHaveBeenCalledExactlyOnceWith(STORE, NOW));
    report(false);
    expect(moveToTopicList).toHaveBeenCalledOnce();
  });

  it('waits for a connection, and tries again when it returns after a failure', async () => {
    const said = vi.spyOn(console, 'error').mockImplementation(() => {});
    const failure = new Error('unavailable');
    vi.mocked(moveToTopicList).mockRejectedValueOnce(failure);
    const { report, setOnline } = setup(false);
    report(true);
    expect(moveToTopicList).not.toHaveBeenCalled();

    setOnline(true);
    await vi.waitFor(() =>
      expect(said).toHaveBeenCalledWith('Could not move the topics to the list.', failure),
    );
    setOnline(false);
    setOnline(true);
    expect(moveToTopicList).toHaveBeenCalledTimes(2);
  });

  it('does not start again while it runs', async () => {
    vi.mocked(moveToTopicList).mockReturnValue(new Promise(() => {}));
    const { report, setOnline } = setup();
    report(true);
    await vi.waitFor(() => expect(moveToTopicList).toHaveBeenCalledOnce());
    setOnline(false);
    setOnline(true);

    expect(moveToTopicList).toHaveBeenCalledOnce();
  });
});
