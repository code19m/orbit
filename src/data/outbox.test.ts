import { FirebaseError } from 'firebase/app';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { memoryDevice } from '~/test/device';
import { RefusedError } from './errors';
import { createOutbox, type Entry, type OutboxOptions } from './outbox';

/** What the learner did in these tests: a letter names the lane, the number the action. */
type Step = `${'a' | 'b'}${number}`;
type Options = OutboxOptions<Step, string>;

const NOW = new Date('2026-12-24T09:00:00Z');
const unreachable = () => new FirebaseError('unavailable', 'No connection.');

/** Lets the device and the promises between an answer and its effect run. */
const settle = () => vi.advanceTimersByTimeAsync(0);

let values: Map<string, unknown>;
let send: ReturnType<typeof vi.fn<Options['send']>>;
let saved: ReturnType<typeof vi.fn<Options['saved']>>;
let refused: ReturnType<typeof vi.fn<Options['refused']>>;
let changed: ReturnType<typeof vi.fn<Options['changed']>>;

beforeEach(() => {
  vi.useFakeTimers({ now: NOW });
  vi.spyOn(console, 'error').mockImplementation(() => {});
  values = new Map();
  send = vi.fn(async () => 'stored');
  saved = vi.fn();
  refused = vi.fn();
  changed = vi.fn();
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

/** An outbox on this device; another call stands for the next visit, or another tab. */
function open(uid = 'u1') {
  const outbox = createOutbox<Step, string>({
    device: memoryDevice(values),
    uid,
    parse: (stored) => {
      const entry = stored as Entry<Step>;
      return /^[ab]\d$/.test(entry.action) ? entry : null;
    },
    lane: (action) => action.charAt(0),
    send,
    saved,
    refused,
    changed,
    now: () => new Date(),
  });
  return { ...outbox, waiting: () => outbox.waiting().map((entry) => entry.action) };
}

/** What was sent, in order. */
const sent = () => send.mock.calls.map(([entry]) => entry.action);
/** What the device keeps. */
const kept = () => [...values.values()].map((entry) => (entry as Entry<Step>).action);

/** A send the test answers itself. */
function answers() {
  let resolve = (_result: string) => {};
  let reject = (_error: unknown) => {};
  const promise = new Promise<string>((yes, no) => {
    resolve = yes;
    reject = no;
  });
  return { promise, resolve, reject };
}

describe('createOutbox', () => {
  it('keeps an action on the device until the server has it', async () => {
    const outbox = open();
    const answer = answers();
    send.mockReturnValueOnce(answer.promise);

    const result = outbox.add('a1');
    await settle();
    expect(outbox.waiting()).toEqual(['a1']);
    expect(kept()).toEqual(['a1']);

    answer.resolve('stored');
    expect(await result).toBe(true);
    const entry = { id: expect.any(String), at: NOW, action: 'a1' };
    expect(saved).toHaveBeenCalledExactlyOnceWith(entry, 'stored');
    expect(outbox.waiting()).toEqual([]);
    await settle();
    expect(kept()).toEqual([]);
  });

  it('says when what waits has changed, once it is known why', async () => {
    const outbox = open();
    const seen: unknown[] = [];
    changed.mockImplementation(() => {
      seen.push([outbox.waiting(), saved.mock.calls.length, refused.mock.calls.length]);
    });
    await outbox.add('a1');
    send.mockRejectedValueOnce(new RefusedError('Not in the Inbox.'));
    await outbox.add('a2');
    expect(seen).toEqual([
      [['a1'], 0, 0],
      [[], 1, 0],
      [['a2'], 1, 0],
      [[], 1, 1],
    ]);
  });

  it('keeps the time the learner acted, when it is given', async () => {
    const at = new Date('2026-12-24T08:59:00Z');
    await open().add('a1', at);
    expect(send).toHaveBeenCalledWith({ id: expect.any(String), at, action: 'a1' });
  });

  it.each([
    ['the server was not reached', unreachable()],
    [
      'the server refused it, as App Check may have had no token',
      new FirebaseError('permission-denied', 'x'),
    ],
    [
      'a part of the app did not load',
      new TypeError('Failed to fetch dynamically imported module'),
    ],
  ])('sends an action again, a little later each time, when %s', async (_, error) => {
    send.mockRejectedValue(error);
    const outbox = open();
    void outbox.add('a1');
    const waits = [1_000, 2_000, 5_000, 15_000, 30_000, 30_000];
    for (const [index, ms] of waits.entries()) {
      await vi.advanceTimersByTimeAsync(ms - 1);
      expect(send).toHaveBeenCalledTimes(index + 1);
      await vi.advanceTimersByTimeAsync(1);
      expect(send).toHaveBeenCalledTimes(index + 2);
    }
    expect(outbox.waiting()).toEqual(['a1']);
    expect(kept()).toEqual(['a1']);
    expect(refused).not.toHaveBeenCalled();
  });

  it('sends an action again that gets no answer in time, and those after it', async () => {
    send.mockReturnValueOnce(new Promise(() => {}));
    const outbox = open();
    void outbox.add('a1');
    void outbox.add('a2');
    await vi.advanceTimersByTimeAsync(29_999);
    expect(sent()).toEqual(['a1']);
    await vi.advanceTimersByTimeAsync(1_001);
    expect(sent()).toEqual(['a1', 'a1', 'a2']);
    expect(outbox.waiting()).toEqual([]);
  });

  it.each([
    ['fails', () => Promise.reject(unreachable())],
    ['gets no answer', () => new Promise<never>(() => {})],
  ])('says that an action that %s is late, until it is saved', async (_, answer) => {
    send.mockImplementation(answer);
    const outbox = open();
    void outbox.add('a1');
    await vi.advanceTimersByTimeAsync(14_999);
    expect(outbox.failing()).toBe(false);
    changed.mockClear();
    await vi.advanceTimersByTimeAsync(1);
    expect(outbox.failing()).toBe(true);
    expect(changed).toHaveBeenCalledOnce();

    send.mockReset().mockResolvedValue('stored');
    await vi.advanceTimersByTimeAsync(30_000);
    expect(outbox.failing()).toBe(false);
    expect(outbox.waiting()).toEqual([]);
  });

  it('counts the time again when it is asked to try again, as when the connection is back', async () => {
    send.mockRejectedValue(unreachable());
    const outbox = open();
    void outbox.add('a1');
    await vi.advanceTimersByTimeAsync(15_000);
    changed.mockClear();
    outbox.retry();
    expect(outbox.failing()).toBe(false);
    expect(changed).toHaveBeenCalledOnce();
    await vi.advanceTimersByTimeAsync(14_999);
    expect(outbox.failing()).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect(outbox.failing()).toBe(true);
  });

  it('tries again at once when asked, such as when the connection is back', async () => {
    send.mockRejectedValueOnce(unreachable());
    const outbox = open();
    const result = outbox.add('a1');
    await settle();
    outbox.retry();
    expect(await result).toBe(true);
  });

  it('drops an action the server refuses, and says so', async () => {
    const outbox = open();
    const error = new RefusedError('Handled on another device.');
    send.mockRejectedValueOnce(error);
    expect(await outbox.add('a1')).toBe(false);
    expect(refused).toHaveBeenCalledExactlyOnceWith(
      { id: expect.any(String), at: NOW, action: 'a1' },
      error,
    );
    expect(saved).not.toHaveBeenCalled();
    expect(outbox.waiting()).toEqual([]);
    await settle();
    expect(kept()).toEqual([]);
  });

  it('sends the actions of a lane one after another, and the others meanwhile', async () => {
    const outbox = open();
    const first = answers();
    send.mockReturnValueOnce(first.promise);
    void outbox.add('a1');
    void outbox.add('a2');
    void outbox.add('b1');
    await settle();
    expect(sent()).toEqual(['a1', 'b1']);

    // Also after a refusal: what comes next may not depend on it.
    first.reject(new RefusedError('Refused.'));
    await settle();
    expect(sent()).toEqual(['a1', 'b1', 'a2']);
  });

  it('tells when a lane is empty, and whether its last action was saved', async () => {
    const outbox = open();
    expect(await outbox.sent('a')).toBe(true);
    const first = answers();
    send.mockReturnValueOnce(first.promise);
    void outbox.add('a1');
    const heard = vi.fn();
    void outbox.sent('a').then(heard);
    expect(await outbox.sent('b')).toBe(true);
    expect(heard).not.toHaveBeenCalled();
    first.reject(new RefusedError('Refused.'));
    await settle();
    expect(heard).toHaveBeenCalledExactlyOnceWith(false);
  });

  it('goes on at the next visit with what an earlier one left, in order', async () => {
    send.mockReturnValue(new Promise(() => {}));
    const before = open();
    for (const action of ['a1', 'b1', 'a2'] as const) {
      void before.add(action);
      await vi.advanceTimersByTimeAsync(1);
    }
    before.stop();
    expect(kept()).toEqual(['a1', 'b1', 'a2']);

    send.mockReset();
    send.mockResolvedValue('stored');
    const outbox = open();
    await outbox.resume();
    expect(outbox.waiting()).toEqual(['a1', 'b1', 'a2']);
    await outbox.settled();
    expect(sent()).toEqual(['a1', 'b1', 'a2']);
    await settle();
    expect(kept()).toEqual([]);
  });

  it('takes on what another tab has added, but nothing of another account', async () => {
    send.mockReturnValue(new Promise(() => {}));
    const outbox = open();
    void open().add('a1');
    void open('u2').add('b1');
    await outbox.resume();
    expect(outbox.waiting()).toEqual(['a1']);
  });

  it('sends an action once when the visit goes on with what it added itself', async () => {
    const outbox = open();
    void outbox.add('a1');
    await outbox.resume();
    await outbox.settled();
    expect(sent()).toEqual(['a1']);
  });

  it('leaves an action of another version of Orbit on the device', async () => {
    values.set('outbox/u1/x', { id: 'x', at: NOW, action: 'new kind' });
    const outbox = open();
    await outbox.resume();
    await outbox.settled();
    expect(send).not.toHaveBeenCalled();
    expect(values.size).toBe(1);
  });

  it('is settled once nothing waits, also what an answer has added', async () => {
    const outbox = open();
    saved.mockImplementationOnce(() => void outbox.add('a2'));
    void outbox.add('a1');
    await outbox.settled();
    expect(sent()).toEqual(['a1', 'a2']);
    expect(outbox.waiting()).toEqual([]);
  });

  it('sends nothing after it was stopped, and leaves what waits on the device', async () => {
    send.mockRejectedValue(unreachable());
    const outbox = open();
    const waits = outbox.add('a1');
    const follows = outbox.add('a2');
    await settle();
    outbox.stop();
    expect(await Promise.all([waits, follows])).toEqual([false, false]);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(send).toHaveBeenCalledOnce();
    expect(refused).not.toHaveBeenCalled();
    expect(kept()).toEqual(['a1', 'a2']);
    expect(await outbox.sent('a')).toBe(false);
  });

  it('removes what the learner gave up, and leaves the rest of the device alone', async () => {
    send.mockRejectedValue(unreachable());
    values.set('u1/topics', 'a copy');
    void open('u2').add('b1');
    const outbox = open();
    void outbox.add('a1');
    await settle();
    await outbox.drop();
    expect([...values.keys()]).toEqual(['u1/topics', expect.stringMatching(/^outbox\/u2\//)]);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(sent()).toEqual(['b1', 'a1', 'b1', 'b1', 'b1', 'b1', 'b1']);
  });
});
