import { describe, expect, it } from 'vitest';
import { ACCESS_CALLS_PER_WRITE, WRITES_PER_BATCH } from './batch';

describe('WRITES_PER_BATCH', () => {
  it('keeps a full batch within the 20 access calls Firestore allows per batched write', () => {
    // The limit is Firestore's, so it is written here, not imported from batch.ts.
    expect(WRITES_PER_BATCH * ACCESS_CALLS_PER_WRITE).toBeLessThanOrEqual(20);
  });
});
