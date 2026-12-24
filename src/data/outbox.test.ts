import { FirebaseError } from 'firebase/app';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { memoryDevice } from '~/test/device';
import { createOutbox, type Entry, type OutboxOptions } from './outbox';

/** What the learner did in these tests: a letter names the lane, the number the action. */
type Step = `${'a' | 'b'}${number}`;

const NOW = new Date('2026-12-24T09:00:00Z');
const unreachable = () => new FirebaseError('unavailable', 'No connection.');
const denied = () => new FirebaseError('permission-denied', 'Refused by the rules.');

/** Lets the device and the promises between an answer and its effect run. */
const settle = () => vi.advanceTimersByTimeAsync(0);

let values: Map<string, unknown>;
let send: ReturnType<typeof vi.fn<OutboxOptions<Step>['send']>>;
let saved: ReturnType<typeof vi.fn<OutboxOptions<Step>['saved']>>;
let refused: ReturnType<typeof vi.fn<OutboxOptions<Step>['refused']>>;
let changed: ReturnType<typeof vi.fn<OutboxOptions<Step>['changed']>>;

beforeEach(() => {
  vi.useFakeTimers({ now: NOW });
  values = new Map();
  send = vi.fn(async () => {});
  saved = vi.fn();
  refused = vi.fn();
  changed = vi.fn();
});

afterEach(() => {
  vi.useRealTimers();
});

/** An outbox on this device; another call stands for the next visit. */
function open() {
  const outbox = createOutbox<Step>({
    device: memoryDevice(values),
    prefix: 'u1/outbox/',
    parse: (stored) => {
      const entry = stored as Entry<Step>;
      return /^[ab]\d$/.test(entry.action) ? entry : null;
    },
    lanes: (action) => [action.charAt(0)],
    send,
    saved,
    refused,
    changed,
    now: () => new Date(),
  });
  return { ...outbox, waiting: () => outbox.waiting().map((entry) => entry.action) };
}

/** What was sent, in order, with whether an earlier try may have been stored. */
const sent = () => send.mock.calls.map(([entry, again]) => [entry.action, again]);
/** What the device keeps. */
const kept = () => [...values.values()].map((entry) => (entry as Entry<Step>).action);

/** A send the test answers itself. */
function answers() {
  let resolve = () => {};
  let reject = (_error: unknown) => {};
  const promise = new Promise<void>((yes, no) => {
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

    answer.resolve();
    expect(await result).toBe(true);
    expect(saved).toHaveBeenCalledExactlyOnceWith({
      id: expect.any(String),
      at: NOW,
      action: 'a1',
    });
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
    send.mockRejectedValueOnce(new Error('Refused.'));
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
    expect(send).toHaveBeenCalledWith({ id: expect.any(String), at, action: 'a1' }, false);
  });

  it('sends an action that did not reach the server again, a little later each time', async () => {
    send.mockRejectedValue(unreachable());
    const outbox = open();
    void outbox.add('a1');
    const waits = [1_000, 2_000, 5_000, 15_000, 30_000, 30_000];
    for (const [index, ms] of waits.entries()) {
      await vi.advanceTimersByTimeAsync(ms - 1);
      expect(send).toHaveBeenCalledTimes(index + 1);
      await vi.advanceTimersByTimeAsync(1);
      expect(send).toHaveBeenCalledTimes(index + 2);
    }
    // Any of the earlier tries may have been stored, with only its answer lost.
    expect(sent().map(([, again]) => again)).toEqual([false, ...waits.map(() => true)]);
    expect(outbox.waiting()).toEqual(['a1']);
    expect(refused).not.toHaveBeenCalled();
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
    const error = new Error('Handled on another device.');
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

  it('gives the rules a few tries, as App Check may have no token yet', async () => {
    send.mockRejectedValueOnce(denied()).mockRejectedValueOnce(denied());
    const outbox = open();
    const accepted = outbox.add('a1');
    await vi.advanceTimersByTimeAsync(3_000);
    expect(await accepted).toBe(true);

    send.mockClear();
    send.mockRejectedValue(denied());
    const result = outbox.add('a2');
    await vi.advanceTimersByTimeAsync(8_000);
    expect(await result).toBe(false);
    expect(send).toHaveBeenCalledTimes(4);
  });

  it('sends the actions of a lane one after another, and the others meanwhile', async () => {
    const outbox = open();
    const first = answers();
    send.mockReturnValueOnce(first.promise);
    void outbox.add('a1');
    void outbox.add('a2');
    void outbox.add('b1');
    await settle();
    expect(sent().map(([action]) => action)).toEqual(['a1', 'b1']);

    // Also after a refusal: what comes next may not depend on it.
    first.reject(new Error('Refused.'));
    await settle();
    expect(sent().map(([action]) => action)).toEqual(['a1', 'b1', 'a2']);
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
    send.mockResolvedValue();
    const outbox = open();
    await outbox.resume();
    expect(outbox.waiting()).toEqual(['a1', 'b1', 'a2']);
    await outbox.settled();
    expect(sent()).toEqual([
      ['a1', true],
      ['b1', true],
      ['a2', true],
    ]);
    await settle();
    expect(kept()).toEqual([]);
  });

  it('sends an action once when the visit goes on with what it added itself', async () => {
    const outbox = open();
    void outbox.add('a1');
    await outbox.resume();
    await outbox.settled();
    expect(sent()).toEqual([['a1', false]]);
  });

  it('leaves an action of another version of Orbit on the device', async () => {
    values.set('u1/outbox/x', { id: 'x', at: NOW, action: 'new kind' });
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
    expect(sent().map(([action]) => action)).toEqual(['a1', 'a2']);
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
  });
});
