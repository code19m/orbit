import type { Proposal } from './content';

/**
 * The background draft worker's rules (architecture.md §5). Each item's draft moves through
 * pending → generating → ready, or failed. The data layer applies these rules inside a
 * transaction, so two devices never draft the same item, and checks {@link holdsClaim} before
 * it stores a result.
 */

export const DRAFT_STATES = ['pending', 'generating', 'ready', 'failed'] as const;
export type DraftState = (typeof DRAFT_STATES)[number];

/** How long a claim lasts. A device that disappears mid-draft frees the item after this. */
export const LEASE_MS = 90_000;
/** Automatic attempts before a draft stays failed and waits for the learner's Retry. */
export const MAX_ATTEMPTS = 3;
/**
 * Wait before automatic attempt 2 and attempt 3. A waiting draft tells the learner "Orbit tries
 * again within a few minutes" (screens.md §6): keep both within that.
 */
export const RETRY_DELAYS_MS = [30_000, 300_000] as const;
/** Drafts generated at the same time by one device. */
export const MAX_CONCURRENT_DRAFTS = 2;

export interface Draft {
  state: DraftState;
  /** Who holds the current claim (state generating); a random id per attempt. */
  claimId: string | null;
  /** When the current claim ends (state generating). */
  leaseUntil: Date | null;
  /** When the next automatic attempt may start (state failed). Null: no more attempts. */
  retryAt: Date | null;
  attempts: number;
  /**
   * Goes up by one each time the draft is restarted, so a restarted draft never looks like an
   * earlier state.
   */
  revision: number;
  error: string | null;
  proposal: Proposal | null;
  model: string | null;
  promptVersion: number | null;
  generatedAt: Date | null;
}

export const NEW_DRAFT: Readonly<Draft> = {
  state: 'pending',
  claimId: null,
  leaseUntil: null,
  retryAt: null,
  attempts: 0,
  revision: 0,
  error: null,
  proposal: null,
  model: null,
  promptVersion: null,
  generatedAt: null,
};

/** True when a generating draft's claim has run out, so its device is presumed gone. */
function leaseExpired(draft: Draft, now: Date): boolean {
  return draft.leaseUntil === null || draft.leaseUntil <= now;
}

/** True when this device may start drafting the item now. */
export function canClaim(draft: Draft, now: Date): boolean {
  switch (draft.state) {
    case 'pending':
      return true;
    case 'generating':
      // A device that vanished mid-draft used an attempt; the limit still applies.
      return leaseExpired(draft, now) && draft.attempts < MAX_ATTEMPTS;
    case 'failed':
      return draft.retryAt !== null && draft.retryAt <= now;
    case 'ready':
      return false;
  }
}

/**
 * The state to show. A generating draft whose claim ran out after the last attempt will never
 * be picked up again, so it shows as failed, with Retry.
 */
export function draftStatus(draft: Draft, now: Date): DraftState {
  const abandoned =
    draft.state === 'generating' && leaseExpired(draft, now) && draft.attempts >= MAX_ATTEMPTS;
  return abandoned ? 'failed' : draft.state;
}

/** The draft while this device generates it. `claimId` identifies this attempt. */
export function claim(draft: Draft, claimId: string, now: Date): Draft {
  return {
    ...draft,
    state: 'generating',
    claimId,
    leaseUntil: new Date(now.getTime() + LEASE_MS),
    retryAt: null,
    attempts: draft.attempts + 1,
  };
}

/**
 * True while the claim is still this attempt's. Another device may have taken over after the
 * lease ran out; then this attempt's result is thrown away instead of overwriting theirs.
 */
export function holdsClaim(draft: Draft, claimId: string): boolean {
  return draft.state === 'generating' && draft.claimId === claimId;
}

/** The draft with the AI's validated proposal. */
export function complete(
  draft: Draft,
  proposal: Proposal,
  provenance: { model: string; promptVersion: number },
  now: Date,
): Draft {
  return {
    ...draft,
    state: 'ready',
    claimId: null,
    leaseUntil: null,
    retryAt: null,
    error: null,
    proposal,
    model: provenance.model,
    promptVersion: provenance.promptVersion,
    generatedAt: now,
  };
}

/** The draft after a failed attempt, with the time of the next automatic attempt, if any. */
export function fail(draft: Draft, error: string, now: Date): Draft {
  const delay = draft.attempts < MAX_ATTEMPTS ? RETRY_DELAYS_MS[draft.attempts - 1] : undefined;
  return {
    ...draft,
    state: 'failed',
    claimId: null,
    leaseUntil: null,
    retryAt: delay === undefined ? null : new Date(now.getTime() + delay),
    error,
  };
}

/**
 * The learner pressed Retry, or asked for a new draft: start again from the beginning, as a
 * new revision.
 */
export function restart(draft: Draft): Draft {
  return {
    ...draft,
    state: 'pending',
    claimId: null,
    leaseUntil: null,
    retryAt: null,
    attempts: 0,
    revision: draft.revision + 1,
    error: null,
  };
}
