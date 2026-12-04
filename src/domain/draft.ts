import type { Proposal } from './content';

/**
 * The background draft worker's rules (architecture.md §5). Each item's draft moves through
 * pending → generating → ready, or failed. The data layer applies these rules inside a
 * transaction, so two devices never draft the same item.
 */

export const DRAFT_STATES = ['pending', 'generating', 'ready', 'failed'] as const;
export type DraftState = (typeof DRAFT_STATES)[number];

/** How long a claim lasts. A device that disappears mid-draft frees the item after this. */
export const LEASE_MS = 90_000;
/** Automatic attempts before a draft stays failed and waits for the learner's Retry. */
export const MAX_ATTEMPTS = 3;
/** Wait before automatic attempt 2 and attempt 3. */
export const RETRY_DELAYS_MS = [30_000, 300_000] as const;
/** Drafts generated at the same time by one device. */
export const MAX_CONCURRENT_DRAFTS = 2;

export interface Draft {
  state: DraftState;
  /** When the current claim ends (state generating). */
  leaseUntil: Date | null;
  /** When the next automatic attempt may start (state failed). Null: no more attempts. */
  retryAt: Date | null;
  attempts: number;
  error: string | null;
  proposal: Proposal | null;
  model: string | null;
  promptVersion: number | null;
  generatedAt: Date | null;
}

export const NEW_DRAFT: Readonly<Draft> = {
  state: 'pending',
  leaseUntil: null,
  retryAt: null,
  attempts: 0,
  error: null,
  proposal: null,
  model: null,
  promptVersion: null,
  generatedAt: null,
};

/** True when this device may start drafting the item now. */
export function canClaim(draft: Draft, now: Date): boolean {
  switch (draft.state) {
    case 'pending':
      return true;
    case 'generating':
      return draft.leaseUntil === null || draft.leaseUntil <= now;
    case 'failed':
      return draft.retryAt !== null && draft.retryAt <= now;
    case 'ready':
      return false;
  }
}

/** The draft while this device generates it. */
export function claim(draft: Draft, now: Date): Draft {
  return {
    ...draft,
    state: 'generating',
    leaseUntil: new Date(now.getTime() + LEASE_MS),
    retryAt: null,
    attempts: draft.attempts + 1,
  };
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
    leaseUntil: null,
    retryAt: delay === undefined ? null : new Date(now.getTime() + delay),
    error,
  };
}

/** The learner pressed Retry, or asked for a new draft: start again from the beginning. */
export function restart(draft: Draft): Draft {
  return { ...draft, state: 'pending', leaseUntil: null, retryAt: null, attempts: 0, error: null };
}
