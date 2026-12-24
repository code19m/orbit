import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { DeviceStore } from '~/platform';
import { memoryDevice } from '~/test/device';
import { createCopies, keepSame, listOf, type Seen, valuesOf } from './copies';
import type { Source } from './live';

interface Word {
  id: string;
  text: string;
  at: Date;
}

const NOW = new Date('2026-12-24T09:00:00Z');
const word = (id: string, text = id): Word => ({ id, text, at: NOW });
const parseWord = (id: string, data: unknown): Word | null => {
  const { text, at } = data as Word;
  return typeof text === 'string' ? { id, text, at } : null;
};
const parseWords = listOf(parseWord);

/** A server list whose answers and failures the test sends. */
function server() {
  let next: ((value: Word[]) => void) | undefined;
  let fail: ((error: unknown) => void) | undefined;
  const starts = vi.fn();
  const source: Source<Word[]> = (onValue, onError) => {
    starts();
    next = onValue;
    fail = onError;
    return () => {
      next = undefined;
      fail = undefined;
    };
  };
  return {
    source,
    starts,
    send: (words: Word[]) => next?.(words),
    refuse: (error: unknown) => fail?.(error),
  };
}

/** Lets the device store answer. */
const settled = () => new Promise((done) => setTimeout(done));

let values: Map<string, unknown>;
let device: DeviceStore;

beforeEach(() => {
  values = new Map();
  device = memoryDevice(values);
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

/** Follows a list and collects what it brings. */
function follow(source: Source<Word[]>, options: { until?: Date; now?: Date } = {}) {
  const seen: Seen<Word[]>[] = [];
  const failures: unknown[] = [];
  const copies = createCopies(device, 'u1', () => options.now ?? NOW);
  const stop = copies.follow(
    'words',
    parseWords,
    source,
    options.until,
  )(
    (value) => seen.push(value),
    (error) => failures.push(error),
  );
  return { seen, failures, stop };
}

/** Stores a copy, as an earlier visit did. */
async function visit(words: Word[], until?: Date) {
  const list = server();
  const { stop } = follow(list.source, until ? { until } : {});
  list.send(words);
  await settled();
  stop();
}

describe('createCopies', () => {
  it('shows what the last visit saw until the server answers', async () => {
    await visit([word('a'), word('b')]);

    const list = server();
    const { seen } = follow(list.source);
    await settled();
    expect(seen).toEqual([{ value: [word('a'), word('b')], live: false }]);

    list.send([word('b'), word('c')]);
    expect(seen[1]).toEqual({ value: [word('b'), word('c')], live: true });
    // The word that did not change is the same object, so its row is not drawn again.
    expect(seen[1]?.value[0]).toBe(seen[0]?.value[1]);
  });

  it('shows no copy once the server has answered', async () => {
    await visit([word('old')]);

    const list = server();
    const { seen } = follow(list.source);
    list.send([word('new')]);
    await settled();
    expect(seen).toEqual([{ value: [word('new')], live: true }]);
  });

  it('starts empty on a device that has no copy', async () => {
    const { seen } = follow(server().source);
    await settled();
    expect(seen).toEqual([]);
  });

  it.each([
    ['of another shape', { value: [{ id: 'a', text: 1 }], until: null }],
    ['that is not a list', { value: 'a', until: null }],
    ['with an entry that has no id', { value: [{ text: 'a' }], until: null }],
    ['from another writer', ['a']],
  ])('ignores a copy %s', async (_name, stored) => {
    values.set('u1/words', stored);
    const { seen, failures } = follow(server().source);
    await settled();
    expect(seen).toEqual([]);
    expect(failures).toEqual([]);
  });

  it('shows a copy only while it is up to date', async () => {
    const until = new Date('2026-12-25T00:00:00Z');
    await visit([word('a')], until);

    const before = follow(server().source, { now: new Date(until.getTime() - 1) });
    const after = follow(server().source, { now: until });
    await settled();
    expect(before.seen).toHaveLength(1);
    expect(after.seen).toHaveLength(0);
  });

  it('shows one that is out of date when the server does not answer', async () => {
    const until = new Date('2026-12-25T00:00:00Z');
    await visit([word('a')], until);

    vi.useFakeTimers();
    const silent = follow(server().source, { now: until });
    const late = server();
    const answered = follow(late.source, { now: until });
    await vi.advanceTimersByTimeAsync(2_999);
    expect(silent.seen).toEqual([]);
    late.send([word('b')]);
    await vi.advanceTimersByTimeAsync(1);
    expect(silent.seen).toEqual([{ value: [word('a')], live: false }]);
    expect(answered.seen).toEqual([{ value: [word('b')], live: true }]);
  });

  it('keeps the copy of each account apart', async () => {
    await visit([word('a')]);
    const seen: unknown[] = [];
    createCopies(device, 'u2', () => NOW).follow(
      'words',
      parseWords,
      server().source,
    )(
      (value) => seen.push(value),
      () => {},
    );
    await settled();
    expect(seen).toEqual([]);
  });

  it('writes the newest list when several arrive while one is being written', async () => {
    const finish: (() => void)[] = [];
    const written: unknown[] = [];
    device = {
      ...device,
      write: (_key, value) => {
        written.push((value as { value: unknown }).value);
        return new Promise((done) => finish.push(done));
      },
    };
    const list = server();
    follow(list.source);
    list.send([word('a')]);
    list.send([word('b')]);
    list.send([word('c')]);
    finish.shift()?.();
    await settled();
    expect(written).toEqual([[word('a')], [word('c')]]);
  });

  it('writes nothing more once it is stopped', async () => {
    let finish = () => {};
    const write = vi.fn(() => new Promise<void>((done) => (finish = done)));
    device = { ...device, write };
    const list = server();
    const { stop } = follow(list.source);
    list.send([word('a')]);
    list.send([word('b')]);
    stop();
    finish();
    await settled();
    expect(write).toHaveBeenCalledTimes(1);
  });

  it('passes on a failure when there is no copy to show', async () => {
    const list = server();
    const { failures } = follow(list.source);
    await settled();
    list.refuse('refused');
    expect(failures).toEqual(['refused']);
  });

  it('keeps the copy on screen and tries again when the server refuses', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    await visit([word('a')]);

    const list = server();
    const { seen, failures } = follow(list.source);
    await settled();
    vi.useFakeTimers();
    list.refuse('refused');
    expect(failures).toEqual([]);
    vi.advanceTimersByTime(2_000);
    expect(list.starts).toHaveBeenCalledTimes(2);

    list.send([word('b')]);
    expect(seen.map((each) => each.live)).toEqual([false, true]);
  });
});

describe('valuesOf', () => {
  it('passes on the values and failures alone', () => {
    const next = vi.fn();
    const error = vi.fn();
    valuesOf<number>((send, fail) => {
      send({ value: 1, live: false });
      send({ value: 2, live: true });
      fail('refused');
      return () => {};
    })(next, error);
    expect(next.mock.calls).toEqual([[1], [2]]);
    expect(error).toHaveBeenCalledWith('refused');
  });
});

describe('keepSame', () => {
  it('returns the last value when nothing changed', () => {
    const last = { theme: 'dark', groups: [{ at: NOW }] };
    expect(keepSame(last, { theme: 'dark', groups: [{ at: new Date(NOW) }] })).toBe(last);
  });

  it('sees changed, added and missing fields and dates', () => {
    const last = { a: 1, at: NOW };
    for (const next of [
      { a: 2, at: NOW },
      { a: 1, at: new Date(0) },
      { a: 1, at: null },
      { a: 1, b: NOW },
      { a: 1, at: NOW, c: 1 },
    ]) {
      expect(keepSame<object>(last, next)).toBe(next);
    }
  });
});
