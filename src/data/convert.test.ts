import { Timestamp } from 'firebase/firestore';
import { describe, expect, it } from 'vitest';
import { toDates } from './convert';

describe('toDates', () => {
  it('turns timestamps into dates at any depth and keeps everything else', () => {
    const at = new Date('2026-12-05T10:00:00.123Z');
    const stored = {
      createdAt: Timestamp.fromDate(at),
      draft: { leaseUntil: Timestamp.fromDate(at), retryAt: null, attempts: 2 },
      list: [Timestamp.fromDate(at), 'text'],
    };
    expect(toDates(stored)).toEqual({
      createdAt: at,
      draft: { leaseUntil: at, retryAt: null, attempts: 2 },
      list: [at, 'text'],
    });
  });
});
