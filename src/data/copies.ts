import type { DeviceStore } from '~/platform';
import { lasting, type Source } from './live';

/**
 * What this device last saw of the learner's data (ADR 0020). Firebase needs several round
 * trips before a listener brings its first value: the account, its token, the connection and
 * the query. So each start shows the copies first, and the lists from the server take their
 * place when they arrive.
 *
 * A copy is only ever shown. It may be old, so whatever acts on a list, or says that a list is
 * empty, waits for the server's ({@link Seen.live}).
 */

/** A value on screen: this device's copy, or live from the server. */
export interface Seen<T> {
  value: T;
  live: boolean;
}

export interface Copies {
  /**
   * `source`, starting with this device's copy of it when the server has not answered yet. Each
   * value from the server becomes the new copy. `parse` checks a stored copy as the documents
   * themselves are checked; one that does not pass, after an update of Orbit, is not shown.
   * After `until`, the copy is out of date: it shows only when the server takes long to answer.
   */
  follow<T>(
    name: string,
    parse: (stored: unknown) => T | null,
    source: Source<T>,
    until?: Date,
  ): Source<Seen<T>>;
}

/** A copy as it is stored. */
interface Stored {
  value: unknown;
  until: Date | null;
}

/** How long the server may take before a copy that is out of date shows, such as without a connection. */
const OUT_OF_DATE_MS = 3_000;

const isStored = (value: unknown): value is Stored =>
  typeof value === 'object' && value !== null && 'value' in value && 'until' in value;

export function createCopies(device: DeviceStore, uid: string, now: () => Date): Copies {
  // A copy is written while the one before is on its way; of those that wait, only the last.
  const waiting = new Map<string, Stored>();
  const writing = new Set<string>();
  const write = async (key: string, copy: Stored) => {
    waiting.set(key, copy);
    if (writing.has(key)) return;
    writing.add(key);
    for (let next = waiting.get(key); next !== undefined; next = waiting.get(key)) {
      waiting.delete(key);
      await device.write(key, next);
    }
    writing.delete(key);
  };

  return {
    follow: (name, parse, source, until) => (next, error) => {
      type Value = ReturnType<typeof parse> & {};
      const key = `${uid}/${name}`;
      let copy: Value | undefined;
      let live = false;
      let stopped = false;

      const read = async () => {
        const stored = await device.read(key);
        if (live || stopped || !isStored(stored)) return;
        if (stored.until !== null && stored.until <= now()) {
          await new Promise((done) => setTimeout(done, OUT_OF_DATE_MS));
          if (live || stopped) return;
        }
        const value = parse(stored.value);
        if (value === null) return;
        copy = value;
        next({ value, live: false });
      };
      void read();

      // With a copy on screen, a listener that fails starts again behind it.
      const stop = lasting(source, () => copy !== undefined)((value) => {
        const shown = !live && copy !== undefined ? keepSame(copy, value) : value;
        live = true;
        next({ value: shown, live: true });
        void write(key, { value, until: until ?? null });
      }, error);
      return () => {
        stopped = true;
        // Signing out removes the copies next: nothing may be written after that.
        waiting.delete(key);
        stop();
      };
    },
  };
}

/** The values alone, for what may show a copy like the real thing. */
export function valuesOf<T>(source: Source<Seen<T>>): Source<T> {
  return (next, error) => source((seen) => next(seen.value), error);
}

/** Plain data that is the same, dates included. */
function same(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null) return false;
  if (a instanceof Date || b instanceof Date) return Number(a) === Number(b);
  const keys = Object.keys(a);
  return (
    keys.length === Object.keys(b).length &&
    keys.every((key) => same(Reflect.get(a, key), Reflect.get(b, key)))
  );
}

const hasId = (value: unknown): value is { id: string } =>
  typeof value === 'object' && value !== null && 'id' in value;

/**
 * `next`, with what is the same as in `last` kept as the object it was. So when a list from the
 * server takes the place of its copy, only the rows that changed are drawn again.
 */
export function keepSame<T>(last: T, next: T): T {
  if (same(last, next)) return last;
  if (!Array.isArray(last) || !Array.isArray(next)) return next;
  const before = new Map(last.filter(hasId).map((entry) => [entry.id, entry]));
  return next.map((entry) => {
    const kept = hasId(entry) ? before.get(entry.id) : undefined;
    return kept !== undefined && same(kept, entry) ? kept : entry;
  }) as T;
}

/** A parser for a stored list of documents: all of them, or null when one does not pass. */
export function listOf<T extends { id: string }>(
  parse: (id: string, data: unknown) => T | null,
): (stored: unknown) => T[] | null {
  return (stored) => {
    if (!Array.isArray(stored)) return null;
    const list = stored.map((entry) => (hasId(entry) ? parse(entry.id, entry) : null));
    return list.includes(null) ? null : (list as T[]);
  };
}
