/**
 * Values kept on this device between visits, in IndexedDB. Orbit works without them, only less
 * well, so nothing here fails: when storage is blocked, full or damaged, a read finds nothing
 * and a write is dropped. {@link DeviceStore.works} tells.
 */
export interface DeviceStore {
  /** The value written last, or undefined. */
  read(key: string): Promise<unknown>;
  /** The values whose keys start with `prefix`, in the order of their keys. */
  list(prefix: string): Promise<unknown[]>;
  /** Keeps a value: plain data, dates included. */
  write(key: string, value: unknown): Promise<void>;
  /** Removes the value with this key, and those whose keys start with it. */
  remove(key: string): Promise<void>;
  /** Removes every value, except those whose keys start with `keep`. */
  clear(keep: string): Promise<void>;
  /** False when the last read or write failed: what is written now is lost with the tab. */
  works(): boolean;
}

/** The one table of the database. */
const TABLE = 'values';

/** Comes after every key that starts with `prefix`. */
const endOf = (prefix: string) => `${prefix}\uffff`;

/**
 * Opens the database `name` on first use. `factory` is the browser's IndexedDB; tests pass a
 * fake. Where there is none, as in some private windows, the store stays empty.
 */
export function createDeviceStore(
  name: string,
  factory: IDBFactory | undefined = globalThis.indexedDB,
): DeviceStore {
  let opened: Promise<IDBDatabase> | undefined;
  let working = true;

  const open = (): Promise<IDBDatabase> => {
    opened ??= new Promise((resolve, reject) => {
      if (!factory) throw new Error('This browser keeps no data.');
      const request = factory.open(name, 1);
      request.onupgradeneeded = () => request.result.createObjectStore(TABLE);
      request.onerror = () => reject(request.error);
      request.onsuccess = () => {
        const database = request.result;
        const reopen = () => {
          opened = undefined;
        };
        // The browser may close it, as iOS does to an app in the background.
        database.onclose = reopen;
        // A newer Orbit in another tab may change the database, which waits until this one lets go.
        database.onversionchange = () => {
          database.close();
          reopen();
        };
        resolve(database);
      };
    });
    return opened;
  };

  /** Runs a transaction; resolves to the result of the request that `ask` returns. */
  const run = (
    database: IDBDatabase,
    mode: IDBTransactionMode,
    ask: (table: IDBObjectStore) => IDBRequest,
  ) =>
    new Promise<unknown>((resolve, reject) => {
      const transaction = database.transaction(TABLE, mode);
      const request = ask(transaction.objectStore(TABLE));
      transaction.oncomplete = () => resolve(request.result);
      transaction.onabort = () => reject(transaction.error);
    });

  /**
   * Runs a transaction, or finds nothing when it fails twice. A connection can break without a
   * word, as in Safari after a time in the background, and stays broken: so the second try opens
   * a new one.
   */
  const attempt = async (
    mode: IDBTransactionMode,
    ask: (table: IDBObjectStore) => IDBRequest,
  ): Promise<unknown> => {
    for (let tries = 0; tries < 2; tries += 1) {
      const connection = open();
      try {
        const result = await run(await connection, mode, ask);
        working = true;
        return result;
      } catch {
        if (opened === connection) opened = undefined;
      }
    }
    working = false;
    return undefined;
  };

  return {
    read: (key) => attempt('readonly', (table) => table.get(key)),
    async list(prefix) {
      const range = [prefix, endOf(prefix)] as const;
      const found = await attempt('readonly', (table) => table.getAll(IDBKeyRange.bound(...range)));
      return (found as unknown[] | undefined) ?? [];
    },
    async write(key, value) {
      await attempt('readwrite', (table) => table.put(value, key));
    },
    async remove(key) {
      const range = [key, endOf(key)] as const;
      await attempt('readwrite', (table) => table.delete(IDBKeyRange.bound(...range)));
    },
    async clear(keep) {
      await attempt('readwrite', (table) => {
        table.delete(IDBKeyRange.upperBound(keep, true));
        return table.delete(IDBKeyRange.lowerBound(endOf(keep), true));
      });
    },
    works: () => working,
  };
}
