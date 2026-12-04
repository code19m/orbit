import { describe, expect, it } from 'vitest';
import type { Proposal } from './content';
import {
  canClaim,
  claim,
  complete,
  type Draft,
  draftStatus,
  fail,
  holdsClaim,
  LEASE_MS,
  MAX_ATTEMPTS,
  NEW_DRAFT,
  restart,
} from './draft';

const now = new Date('2026-12-05T10:00:00Z');
const later = (ms: number) => new Date(now.getTime() + ms);

describe('canClaim', () => {
  it('claims a new draft at once', () => {
    expect(canClaim(NEW_DRAFT, now)).toBe(true);
  });

  it('waits for another device until its lease ends', () => {
    const generating = claim(NEW_DRAFT, 'c1', now);
    expect(canClaim(generating, later(LEASE_MS - 1))).toBe(false);
    expect(canClaim(generating, later(LEASE_MS))).toBe(true);
    expect(canClaim({ ...generating, leaseUntil: null }, now)).toBe(true);
  });

  it('never claims a ready draft', () => {
    expect(canClaim({ ...NEW_DRAFT, state: 'ready' }, now)).toBe(false);
  });

  it('counts an abandoned claim as an attempt and stops at the limit', () => {
    let draft: Draft = NEW_DRAFT;
    for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
      expect(canClaim(draft, now)).toBe(true);
      // The device disappears mid-draft: the claim is never completed or failed.
      draft = { ...claim(draft, `c${attempt}`, now), leaseUntil: now };
    }
    expect(canClaim(draft, later(86_400_000))).toBe(false);
    expect(draftStatus(draft, now)).toBe('failed');
    expect(draftStatus({ ...draft, leaseUntil: later(1) }, now)).toBe('generating');
  });
});

describe('holdsClaim', () => {
  it('lets only the device that holds the claim store its result', () => {
    const mine = claim(NEW_DRAFT, 'mine', now);
    // After the lease ran out, another device claimed the item.
    const theirs = claim(mine, 'theirs', later(LEASE_MS));
    expect(holdsClaim(mine, 'mine')).toBe(true);
    expect(holdsClaim(theirs, 'mine')).toBe(false);
    expect(holdsClaim(fail(mine, 'x', now), 'mine')).toBe(false);
  });
});

describe('draft lifecycle', () => {
  it('stores the proposal and its provenance', () => {
    const proposal = { kind: 'question' } as Proposal;
    const ready = complete(
      claim(NEW_DRAFT, 'c1', now),
      proposal,
      { model: 'm', promptVersion: 2 },
      now,
    );
    expect(ready).toMatchObject({
      state: 'ready',
      proposal,
      model: 'm',
      promptVersion: 2,
      generatedAt: now,
      claimId: null,
      leaseUntil: null,
      attempts: 1,
    });
  });

  it('retries after 30 s, then 5 min, then stays failed', () => {
    let draft: Draft = NEW_DRAFT;
    const retryDelays: (number | null)[] = [];
    for (let attempt = 1; attempt <= 3; attempt++) {
      draft = fail(claim(draft, `c${attempt}`, now), 'timeout', now);
      retryDelays.push(draft.retryAt ? draft.retryAt.getTime() - now.getTime() : null);
    }
    expect(retryDelays).toEqual([30_000, 300_000, null]);
    expect(draft).toMatchObject({ state: 'failed', attempts: 3, error: 'timeout' });
    expect(canClaim(draft, later(86_400_000))).toBe(false);
  });

  it('claims a failed draft only once its wait is over', () => {
    const failed = fail(claim(NEW_DRAFT, 'c1', now), 'quota', now);
    expect(canClaim(failed, later(29_999))).toBe(false);
    expect(canClaim(failed, later(30_000))).toBe(true);
  });

  it('starts again from zero on Retry, as a new revision', () => {
    const failed = fail(
      claim(claim(claim(NEW_DRAFT, 'c1', now), 'c2', now), 'c3', now),
      'bad output',
      now,
    );
    const restarted = restart(failed);
    expect(restarted).toMatchObject({ state: 'pending', attempts: 0, error: null, revision: 1 });
    // Unlike a brand-new draft, a restarted one shows that it was restarted.
    expect(restarted).not.toEqual(NEW_DRAFT);
    expect(restart(restarted).revision).toBe(2);
  });

  it('keeps the revision through claim, completion and failure', () => {
    const restarted = restart(NEW_DRAFT);
    const claimed = claim(restarted, 'c1', now);
    const proposal = { kind: 'question' } as Proposal;
    expect(claimed.revision).toBe(1);
    expect(complete(claimed, proposal, { model: 'm', promptVersion: 1 }, now).revision).toBe(1);
    expect(fail(claimed, 'timeout', now).revision).toBe(1);
  });
});
