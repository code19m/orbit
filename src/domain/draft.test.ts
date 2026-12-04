import { describe, expect, it } from 'vitest';
import type { Proposal } from './content';
import { canClaim, claim, complete, type Draft, fail, LEASE_MS, NEW_DRAFT, restart } from './draft';

const now = new Date('2026-12-05T10:00:00Z');
const later = (ms: number) => new Date(now.getTime() + ms);

describe('canClaim', () => {
  it('claims a new draft at once', () => {
    expect(canClaim(NEW_DRAFT, now)).toBe(true);
  });

  it('waits for another device until its lease ends', () => {
    const generating = claim(NEW_DRAFT, now);
    expect(canClaim(generating, later(LEASE_MS - 1))).toBe(false);
    expect(canClaim(generating, later(LEASE_MS))).toBe(true);
    expect(canClaim({ ...generating, leaseUntil: null }, now)).toBe(true);
  });

  it('never claims a ready draft', () => {
    expect(canClaim({ ...NEW_DRAFT, state: 'ready' }, now)).toBe(false);
  });
});

describe('draft lifecycle', () => {
  it('stores the proposal and its provenance', () => {
    const proposal = { kind: 'question' } as Proposal;
    const ready = complete(claim(NEW_DRAFT, now), proposal, { model: 'm', promptVersion: 2 }, now);
    expect(ready).toMatchObject({
      state: 'ready',
      proposal,
      model: 'm',
      promptVersion: 2,
      generatedAt: now,
      leaseUntil: null,
      attempts: 1,
    });
  });

  it('retries after 30 s, then 5 min, then stays failed', () => {
    let draft: Draft = NEW_DRAFT;
    const retryDelays: (number | null)[] = [];
    for (let attempt = 1; attempt <= 3; attempt++) {
      draft = fail(claim(draft, now), 'timeout', now);
      retryDelays.push(draft.retryAt ? draft.retryAt.getTime() - now.getTime() : null);
    }
    expect(retryDelays).toEqual([30_000, 300_000, null]);
    expect(draft).toMatchObject({ state: 'failed', attempts: 3, error: 'timeout' });
    expect(canClaim(draft, later(86_400_000))).toBe(false);
  });

  it('claims a failed draft only once its wait is over', () => {
    const failed = fail(claim(NEW_DRAFT, now), 'quota', now);
    expect(canClaim(failed, later(29_999))).toBe(false);
    expect(canClaim(failed, later(30_000))).toBe(true);
  });

  it('starts again from zero on Retry', () => {
    const failed = fail(claim(claim(claim(NEW_DRAFT, now), now), now), 'bad output', now);
    expect(restart(failed)).toMatchObject({ state: 'pending', attempts: 0, error: null });
  });
});
