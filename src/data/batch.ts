import { type WriteBatch, writeBatch } from 'firebase/firestore';
import type { UserStore } from './store';

/**
 * Firestore allows 20 document access calls (`exists()`, `get()`, `getAfter()`) in the rules
 * of one batched write or transaction. Each write's calls are counted separately, even when
 * every write reads the same document, and the batch total is their sum. Over the limit, the
 * whole batch is refused with permission-denied. The emulator does not enforce the limit
 * (architecture.md §3). See "Data validation for atomic operations" in
 * https://firebase.google.com/docs/firestore/manage-data/transactions.
 */
const ACCESS_CALLS_PER_REQUEST = 20;

/**
 * Access calls the rules make for one write of an item or card: one `exists()` for the
 * allowlist entry, in `allowed()` in firestore.rules. Change it when the rules change.
 */
export const ACCESS_CALLS_PER_WRITE = 1;

/** Calls kept unused, in case Firestore counts more than the documentation says. */
const ACCESS_CALL_MARGIN = 5;

/** Writes in one batch: (20 − 5) / 1 = 15. Large writes are split into batches of this size. */
export const WRITES_PER_BATCH = Math.floor(
  (ACCESS_CALLS_PER_REQUEST - ACCESS_CALL_MARGIN) / ACCESS_CALLS_PER_WRITE,
);

/**
 * A write split into batches stopped part way. The first `saved` entries were stored, the
 * rest were not, so the app can say so and offer the rest again.
 */
export class PartialSaveError extends Error {
  constructor(
    readonly saved: number,
    readonly total: number,
    options: { cause: unknown },
  ) {
    super(`Saved ${saved} of ${total}`, options);
    this.name = 'PartialSaveError';
  }
}

/** Whole groups in one batch: their entries, and how many groups they are. */
interface Batch<T> {
  entries: T[];
  groups: number;
}

/** Puts whole groups into batches of at most {@link WRITES_PER_BATCH} entries. */
function pack<T>(groups: readonly (readonly T[])[]): Batch<T>[] {
  const batches: Batch<T>[] = [];
  let current: Batch<T> = { entries: [], groups: 0 };
  for (const group of groups) {
    if (group.length > WRITES_PER_BATCH) throw new Error('A group does not fit in one batch.');
    if (current.entries.length + group.length > WRITES_PER_BATCH) {
      batches.push(current);
      current = { entries: [], groups: 0 };
    }
    current.entries.push(...group);
    current.groups += 1;
  }
  if (current.entries.length > 0) batches.push(current);
  return batches;
}

/**
 * Writes the groups' entries in order, in batches of at most {@link WRITES_PER_BATCH}. A group
 * is never split, so its writes succeed or fail together; each batch is all or nothing. When a
 * batch fails, the later ones are not tried. If an earlier batch was saved, a
 * {@link PartialSaveError} says how many entries were stored; if nothing was saved, the
 * original error is thrown, so the caller sees its cause (for example permission-denied).
 * After each stored batch, `onProgress` hears how many groups are stored so far.
 */
export async function writeInBatches<T>(
  store: UserStore,
  groups: readonly (readonly T[])[],
  write: (batch: WriteBatch, entry: T) => void,
  onProgress?: (savedGroups: number) => void,
): Promise<void> {
  const total = groups.reduce((sum, group) => sum + group.length, 0);
  let saved = 0;
  let savedGroups = 0;
  for (const { entries, groups: count } of pack(groups)) {
    const batch = writeBatch(store.db);
    for (const entry of entries) write(batch, entry);
    try {
      await batch.commit();
    } catch (error) {
      if (saved === 0) throw error;
      throw new PartialSaveError(saved, total, { cause: error });
    }
    saved += entries.length;
    savedGroups += count;
    onProgress?.(savedGroups);
  }
}
