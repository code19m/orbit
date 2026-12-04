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
const ACCESS_CALLS_PER_WRITE = 1;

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

/**
 * Writes the entries in order, in batches of {@link WRITES_PER_BATCH}. Each batch is all or
 * nothing; when one fails, the later ones are not tried and a {@link PartialSaveError} says
 * how many entries the earlier batches stored.
 */
export async function writeInBatches<T>(
  store: UserStore,
  entries: readonly T[],
  write: (batch: WriteBatch, entry: T) => void,
): Promise<void> {
  for (let start = 0; start < entries.length; start += WRITES_PER_BATCH) {
    const batch = writeBatch(store.db);
    for (const entry of entries.slice(start, start + WRITES_PER_BATCH)) write(batch, entry);
    try {
      await batch.commit();
    } catch (error) {
      throw new PartialSaveError(start, entries.length, { cause: error });
    }
  }
}
