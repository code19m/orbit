import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createDeviceStore } from './device-store';

/** A range of keys, as a question about one key. */
type Range = (key: string) => boolean;
const RANGES = {
  bound:
    (lower: string, upper: string): Range =>
    (key) =>
      key >= lower && key <= upper,
  // Both are only used with their end left out.
  lowerBound:
    (lower: string, open: true): Range =>
    (key) =>
      open && key > lower,
  upperBound:
    (upper: string, open: true): Range =>
    (key) =>
      open && key < upper,
};

/** The parts of IndexedDB the store uses, answering in microtasks as the browser does later. */
function fakeIndexedDb() {
  const tables = new Map<string, Map<string, unknown>>();
  const connections: FakeDatabase[] = [];
  let failing = false;

  class FakeDatabase {
    onclose: (() => void) | null = null;
    onversionchange: (() => void) | null = null;
    closed = false;
    /** Every request fails, as Safari does to a connection after a time in the background. */
    broken = false;
    constructor() {
      connections.push(this);
    }
    close() {
      this.closed = true;
    }
    createObjectStore(name: string) {
      tables.set(name, new Map());
    }
    transaction(name: string) {
      if (this.closed) throw new DOMException('The connection is closed.', 'InvalidStateError');
      const fails = failing || this.broken;
      const table = tables.get(name) ?? new Map<string, unknown>();
      const transaction = {
        error: new DOMException('The disk is full.', 'QuotaExceededError'),
        oncomplete: () => {},
        onabort: () => {},
        objectStore: () => ({
          get: (key: string) => ({ result: structuredClone(table.get(key)) }),
          put: (value: unknown, key: string) => {
            const copy = structuredClone(value);
            if (!fails) table.set(key, copy);
            return { result: key };
          },
          getAll: (range: Range) => ({
            result: [...table.keys()]
              .filter(range)
              .sort()
              .map((key) => structuredClone(table.get(key))),
          }),
          delete: (range: Range) => {
            for (const key of [...table.keys()].filter(range)) table.delete(key);
            return { result: undefined };
          },
        }),
      };
      queueMicrotask(() => (fails ? transaction.onabort() : transaction.oncomplete()));
      return transaction;
    }
  }

  return {
    connections,
    /** Makes every read and write fail, as on a full disk. */
    fail: (now: boolean) => {
      failing = now;
    },
    open: () => {
      const request = {
        result: new FakeDatabase(),
        onupgradeneeded: () => {},
        onsuccess: () => {},
        onerror: () => {},
      };
      queueMicrotask(() => {
        if (tables.size === 0) request.onupgradeneeded();
        request.onsuccess();
      });
      return request;
    },
  };
}

beforeEach(() => {
  vi.stubGlobal('IDBKeyRange', RANGES);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

function setup() {
  const database = fakeIndexedDb();
  return { database, store: createDeviceStore('orbit', database as unknown as IDBFactory) };
}

describe('createDeviceStore', () => {
  it('keeps values, dates included, until they are removed', async () => {
    const { store } = setup();
    expect(await store.read('a')).toBeUndefined();
    await store.write('a', { at: new Date(5) });
    expect(await store.read('a')).toEqual({ at: new Date(5) });
    await store.remove('a');
    expect(await store.read('a')).toBeUndefined();
  });

  describe('with values under several prefixes', () => {
    const KEYS = ['a/topics', 'outbox/u1/1', 'outbox/u1/2', 'outbox/u10/1', 'u1/topics'];
    const filled = async () => {
      const { store } = setup();
      for (const key of [...KEYS].reverse()) await store.write(key, key);
      return store;
    };

    it('lists those of one, in the order of their keys', async () => {
      const store = await filled();
      expect(await store.list('outbox/u1/')).toEqual(['outbox/u1/1', 'outbox/u1/2']);
      expect(await store.list('u2/')).toEqual([]);
    });

    it('removes those of one', async () => {
      const store = await filled();
      await store.remove('outbox/u1/');
      expect(await store.list('')).toEqual(['a/topics', 'outbox/u10/1', 'u1/topics']);
    });

    it('removes all but those of one', async () => {
      const store = await filled();
      await store.clear('outbox/');
      expect(await store.list('')).toEqual(['outbox/u1/1', 'outbox/u1/2', 'outbox/u10/1']);
    });
  });

  it('opens the database once', async () => {
    const { database, store } = setup();
    await Promise.all([store.write('a', 1), store.read('a'), store.read('b')]);
    expect(database.connections).toHaveLength(1);
  });

  it('opens it again after the browser closed it, or another tab needed it', async () => {
    const { database, store } = setup();
    await store.write('a', 1);
    database.connections[0]?.onclose?.();
    expect(await store.read('a')).toBe(1);
    database.connections[1]?.onversionchange?.();
    expect(database.connections[1]?.closed).toBe(true);
    expect(await store.read('a')).toBe(1);
    expect(database.connections).toHaveLength(3);
  });

  it('repeats a write that failed on a broken connection, on a new one', async () => {
    const { database, store } = setup();
    await store.write('a', 1);
    const [connection] = database.connections;
    if (connection) connection.broken = true;
    await store.write('a', 2);
    expect(store.works()).toBe(true);
    expect(await store.read('a')).toBe(2);
    expect(database.connections).toHaveLength(2);
  });

  it('finds nothing and drops what it is given while the disk is full, and says so', async () => {
    const { database, store } = setup();
    await store.write('a', 1);
    expect(store.works()).toBe(true);
    database.fail(true);
    await store.write('a', 2);
    expect(store.works()).toBe(false);
    expect(await store.read('a')).toBeUndefined();
    expect(await store.list('a')).toEqual([]);
    database.fail(false);
    expect(await store.read('a')).toBe(1);
    expect(store.works()).toBe(true);
  });

  it('drops a value that cannot be stored', async () => {
    const { store } = setup();
    await store.write('a', () => {});
    expect(await store.read('a')).toBeUndefined();
  });

  it('stays empty where the browser has no storage, or blocks it', async () => {
    const blocked = {
      open: () => {
        throw new DOMException('Blocked', 'SecurityError');
      },
    } as unknown as IDBFactory;
    for (const store of [createDeviceStore('orbit', undefined), createDeviceStore('o', blocked)]) {
      await store.write('a', 1);
      expect(await store.read('a')).toBeUndefined();
      expect(await store.list('a')).toEqual([]);
      await store.remove('a');
      await store.clear('b');
      expect(store.works()).toBe(false);
    }
  });
});
