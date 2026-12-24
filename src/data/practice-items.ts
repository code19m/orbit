import type { DeviceStore } from '~/platform';
import { listOf } from './copies';
import { readItems } from './items';
import { type Item, parseItem } from './schemas';
import type { UserStore } from './store';

/**
 * The content of practice's cards. This device keeps what it read last (ADR 0020), so a session
 * opens with a card at once, while the server's answer to the rest is on its way.
 */
export interface PracticeItems {
  /** Reads items from the server, which this device then keeps. One that is gone is left out. */
  read: (itemIds: readonly string[]) => Promise<Item[]>;
  /** What this device keeps, by item id. It may be old. */
  kept: () => Promise<ReadonlyMap<string, Item>>;
  /** Reads the items that this device does not keep yet, such as those practice needs next. */
  prepare: (itemIds: readonly string[]) => Promise<void>;
  /** Keeps nothing more on this device. */
  stop: () => void;
}

/** How many items the device keeps: more than a usual day of practice. */
const KEPT = 100;

export function createPracticeItems(store: UserStore, device: DeviceStore): PracticeItems {
  const key = `${store.uid}/practice`;
  /** The one read last is at the end. */
  const items = new Map<string, Item>();
  /** Items that {@link PracticeItems.prepare} has asked for: one that is gone is not kept. */
  const asked = new Set<string>();
  let stopped = false;

  const loaded = device.read(key).then((stored) => {
    for (const item of parseItems(stored) ?? []) items.set(item.id, item);
  });

  const keep = async (read: readonly Item[]) => {
    await loaded;
    if (stopped || read.length === 0) return;
    for (const item of read) {
      items.delete(item.id);
      items.set(item.id, item);
    }
    for (const id of [...items.keys()].slice(0, -KEPT)) {
      items.delete(id);
      asked.delete(id);
    }
    await device.write(key, [...items.values()]);
  };

  const read: PracticeItems['read'] = async (itemIds) => {
    const found = await readItems(store, itemIds);
    void keep(found);
    return found;
  };

  return {
    read,
    async kept() {
      await loaded;
      return items;
    },
    async prepare(itemIds) {
      await loaded;
      const missing = itemIds.filter((id) => !items.has(id) && !asked.has(id));
      if (stopped || missing.length === 0) return;
      for (const id of missing) asked.add(id);
      try {
        await read(missing);
      } catch {
        // Practice then reads them itself, and says so when it cannot.
        for (const id of missing) asked.delete(id);
      }
    },
    stop() {
      stopped = true;
    },
  };
}

const parseItems = listOf(parseItem);
