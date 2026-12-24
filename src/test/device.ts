import { type Copies, createCopies } from '~/data/copies';
import type { PracticeItems } from '~/data/practice-items';

type DeviceStore = Parameters<typeof createCopies>[0];

/** A device store in memory. `values` shows what is stored, by key. */
export function memoryDevice(values = new Map<string, unknown>()): DeviceStore {
  return {
    read: async (key) => structuredClone(values.get(key)),
    list: async (prefix) =>
      [...values.keys()]
        .filter((key) => key.startsWith(prefix))
        .sort()
        .map((key) => structuredClone(values.get(key))),
    write: async (key, value) => void values.set(key, structuredClone(value)),
    remove: async (prefix) => {
      for (const key of [...values.keys()]) if (key.startsWith(prefix)) values.delete(key);
    },
    clear: async (keep) => {
      for (const key of [...values.keys()]) if (!key.startsWith(keep)) values.delete(key);
    },
    works: () => true,
  };
}

/** The content of practice's cards on a device that keeps none. */
export const noItems = (): Omit<PracticeItems, 'stop'> => ({
  read: async () => [],
  kept: async () => new Map(),
  prepare: async () => {},
});

/** The copies of a device that has seen nothing yet. */
export const noCopies = (): Copies => createCopies(memoryDevice(), 'u1', () => new Date(0));
