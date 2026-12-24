import { describe, expect, it } from 'vitest';
import { createDeviceStore } from './device-store';

/** The parts of IndexedDB the store uses, answering in microtasks as the browser does later. */
function fakeIndexedDb() {
  const tables = new Map<string, Map<string, unknown>>();
  const connections: FakeDatabase[] = [];
  let failing = false;

  class FakeDatabase {
    onclose: (() => void) | null = null;
    onversionchange: (() => void) | null = null;
    closed = false;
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
      const table = tables.get(name) ?? new Map<string, unknown>();
      const transaction = {
        error: new DOMException('The disk is full.', 'QuotaExceededError'),
        oncomplete: () => {},
        onabort: () => {},
        objectStore: () => ({
          get: (key: string) => ({ result: structuredClone(table.get(key)) }),
          put: (value: unknown, key: string) => {
            const copy = structuredClone(value);
            if (!failing) table.set(key, copy);
            return { result: key };
          },
          clear: () => {
            table.clear();
            return { result: undefined };
          },
        }),
      };
      queueMicrotask(() => (failing ? transaction.onabort() : transaction.oncomplete()));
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

function setup() {
  const database = fakeIndexedDb();
  return { database, store: createDeviceStore('orbit', database as unknown as IDBFactory) };
}

describe('createDeviceStore', () => {
  it('keeps values, dates included, until they are cleared', async () => {
    const { store } = setup();
    expect(await store.read('a')).toBeUndefined();
    await store.write('a', { at: new Date(5) });
    expect(await store.read('a')).toEqual({ at: new Date(5) });
    await store.clear();
    expect(await store.read('a')).toBeUndefined();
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

  it('finds nothing and drops what it is given while the disk is full', async () => {
    const { database, store } = setup();
    await store.write('a', 1);
    database.fail(true);
    await store.write('a', 2);
    expect(await store.read('a')).toBeUndefined();
    database.fail(false);
    expect(await store.read('a')).toBe(1);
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
      await store.clear();
    }
  });
});
