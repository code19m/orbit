import { type Copies, createCopies } from '~/data/copies';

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
    remove: async (key) => void values.delete(key),
    clear: async () => values.clear(),
  };
}

/** The copies of a device that has seen nothing yet. */
export const noCopies = (): Copies => createCopies(memoryDevice(), 'u1', () => new Date(0));
