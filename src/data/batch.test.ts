import type { Firestore, WriteBatch } from 'firebase/firestore';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  ACCESS_CALLS_PER_WRITE,
  PartialSaveError,
  WRITES_PER_BATCH,
  writeInBatches,
} from './batch';
import type { UserStore } from './store';

/** A batch that holds the entries written to it. */
interface FakeBatch {
  entries: string[];
}

// Each commit takes the next outcome; with none left, it succeeds.
const commits = vi.hoisted(() => ({ sizes: [] as number[], outcomes: [] as unknown[] }));

vi.mock('firebase/firestore', async (original) => ({
  ...(await original<typeof import('firebase/firestore')>()),
  writeBatch: () => {
    const batch: FakeBatch & { commit: () => Promise<void> } = {
      entries: [],
      commit: () => {
        commits.sizes.push(batch.entries.length);
        const failure = commits.outcomes.shift();
        return failure === undefined ? Promise.resolve() : Promise.reject(failure);
      },
    };
    return batch;
  },
}));

describe('WRITES_PER_BATCH', () => {
  it('keeps a full batch within the 20 access calls Firestore allows per batched write', () => {
    // The limit is Firestore's, so it is written here, not imported from batch.ts.
    expect(WRITES_PER_BATCH * ACCESS_CALLS_PER_WRITE).toBeLessThanOrEqual(20);
  });
});

describe('writeInBatches', () => {
  const store = { db: {} as Firestore, uid: 'u1' } as UserStore;
  const write = (batch: WriteBatch, entry: string) => {
    (batch as unknown as FakeBatch).entries.push(entry);
  };
  // Groups of three: as many as fill one batch, and two more for a second batch.
  const perBatch = Math.floor(WRITES_PER_BATCH / 3);
  const groups = Array.from({ length: perBatch + 2 }, (_, group) =>
    [0, 1, 2].map((entry) => `${group}.${entry}`),
  );

  beforeEach(() => {
    commits.sizes = [];
    commits.outcomes = [];
  });

  it('keeps each group in one batch, and reports the stored groups after each batch', async () => {
    const progress: number[] = [];
    await writeInBatches(store, groups, write, (saved) => progress.push(saved));
    expect(commits.sizes).toEqual([perBatch * 3, 6]);
    expect(progress).toEqual([perBatch, perBatch + 2]);
  });

  it('says how many entries were stored when a later batch fails, and reports no more', async () => {
    commits.outcomes.push(undefined, new Error('permission-denied'));
    const progress: number[] = [];
    const writing = writeInBatches(store, groups, write, (saved) => progress.push(saved));
    await expect(writing).rejects.toBeInstanceOf(PartialSaveError);
    await expect(writing).rejects.toMatchObject({ saved: perBatch * 3, total: groups.length * 3 });
    expect(progress).toEqual([perBatch]);
  });

  it('passes on the error itself when the first batch fails', async () => {
    const denied = new Error('permission-denied');
    commits.outcomes.push(denied);
    const progress: number[] = [];
    await expect(
      writeInBatches(store, groups, write, (saved) => progress.push(saved)),
    ).rejects.toBe(denied);
    expect(progress).toEqual([]);
  });
});
