/**
 * Values kept on this device between visits, in IndexedDB. Orbit works without them, only less
 * well, so nothing here fails: when storage is blocked, full or damaged, a read finds nothing
 * and a write is dropped.
 */
export interface DeviceStore {
  /** The value written last, or undefined. */
  read(key: string): Promise<unknown>;
  /** The values whose keys start with `prefix`, in the order of their keys. */
  list(prefix: string): Promise<unknown[]>;
  /** Keeps a value: plain data, dates included. */
  write(key: string, value: unknown): Promise<void>;
  remove(key: string): Promise<void>;
  /** Removes every value. */
  clear(): Promise<void>;
}

/** The one table of the database. */
const TABLE = 'values';

/**
 * Opens the database `name` on first use. `factory` is the browser's IndexedDB; tests pass a
 * fake. Where there is none, as in some private windows, the store stays empty.
 */
export function createDeviceStore(
  name: string,
  factory: IDBFactory | undefined = globalThis.indexedDB,
): DeviceStore {
  let opened: Promise<IDBDatabase> | undefined;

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

  const run = async (
    mode: IDBTransactionMode,
    request: (table: IDBObjectStore) => IDBRequest,
  ): Promise<unknown> => {
    const database = await open();
    return new Promise((resolve, reject) => {
      const transaction = database.transaction(TABLE, mode);
      const sent = request(transaction.objectStore(TABLE));
      transaction.oncomplete = () => resolve(sent.result);
      transaction.onabort = () => reject(transaction.error);
    });
  };

  const attempt: typeof run = async (mode, request) => {
    try {
      return await run(mode, request);
    } catch {
      // A connection that broke stays broken: the next call opens a new one.
      opened = undefined;
      return undefined;
    }
  };

  return {
    read: (key) => attempt('readonly', (table) => table.get(key)),
    async list(prefix) {
      const range = [prefix, `${prefix}\uffff`] as const;
      const found = await attempt('readonly', (table) => table.getAll(IDBKeyRange.bound(...range)));
      return (found as unknown[] | undefined) ?? [];
    },
    async write(key, value) {
      await attempt('readwrite', (table) => table.put(value, key));
    },
    async remove(key) {
      await attempt('readwrite', (table) => table.delete(key));
    },
    async clear() {
      await attempt('readwrite', (table) => table.clear());
    },
  };
}
