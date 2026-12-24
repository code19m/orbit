import type { AiFailure } from '~/ai/client';
import type { Item } from '~/data/schemas';
import type { Proposal } from '~/domain/content';
import { draftStatus } from '~/domain/draft';
import type { CardContent } from '~/domain/edit';
import type { ItemKind } from '~/domain/model';
import { AI_MESSAGES, draftErrorMessage } from '~/features/common';

/**
 * What the learner sees of an item's draft (screens.md §6): being written, ready, waiting for
 * an automatic retry or for a connection, or failed with a reason and Try again. A draft that
 * is not ready says what happened in `title` and what helps in `reason`, in the same words in
 * the list and on the item.
 */
export type DraftView =
  | { state: 'writing' }
  | { state: 'ready'; proposal: Proposal }
  | { state: 'waiting'; title: string; reason: string }
  | { state: 'offline'; title: string; reason: string }
  | { state: 'failed'; title: string; reason: string };

/** Messages from screens.md §11. */
const FAILED = 'The AI could not write this card.';
/**
 * A draft that waits for its next automatic attempt. They come 30 s and 5 min after a failure
 * (domain/draft.ts, RETRY_DELAYS_MS), so "within a few minutes" holds for both.
 */
const RETRIES = 'Orbit tries again within a few minutes.';
const BUSY = 'The AI is busy.';
/**
 * While a draft waits, Orbit tries again by itself, so a reason's own advice to try again
 * later is left out. Advice the learner can act on stays: other words, or a connection.
 */
const WAITING: Partial<Record<AiFailure, { title: string; advice: string }>> = {
  blocked: { title: 'The AI could not write this.', advice: 'Try different words.' },
  network: { title: 'Could not reach the AI.', advice: 'Check your connection.' },
};

/** Orbit drafts by itself once it can, so there is nothing for the learner to try. */
const OFFLINE: DraftView = {
  state: 'offline',
  title: 'Waiting for a connection.',
  reason: 'The AI writes the card when you are back online.',
};

/** The words for a draft that waits for an automatic attempt after `error`. */
function waiting(error: string | null): DraftView {
  const words =
    error !== null && Object.hasOwn(WAITING, error) ? WAITING[error as AiFailure] : undefined;
  return words
    ? { state: 'waiting', title: words.title, reason: `${words.advice} ${RETRIES}` }
    : { state: 'waiting', title: BUSY, reason: RETRIES };
}

export function draftView(item: Item, now: Date, online: boolean): DraftView {
  const { draft } = item;
  switch (draftStatus(draft, now)) {
    case 'pending':
    case 'generating':
      return online ? { state: 'writing' } : OFFLINE;
    case 'ready':
      // A stored proposal that no longer passes its schema reads as none; it is drafted again.
      return draft.proposal
        ? { state: 'ready', proposal: draft.proposal }
        : { state: 'failed', title: FAILED, reason: AI_MESSAGES['invalid-output'] };
    case 'failed':
      // An abandoned claim has no automatic attempt left, like a draft with no retry time.
      if (draft.state !== 'failed' || draft.retryAt === null) {
        return { state: 'failed', title: FAILED, reason: draftErrorMessage(draft.error) };
      }
      return online ? waiting(draft.error) : OFFLINE;
  }
}

/**
 * The kind once it is known: chosen by the learner, or found by the current draft. A draft
 * asked for again keeps the last proposal until the new one replaces it, and the new one may
 * find another kind, so only a ready draft's kind counts.
 */
export function knownKind(item: Item): ItemKind | null {
  if (item.kind !== null) return item.kind;
  return item.draft.state === 'ready' ? (item.draft.proposal?.kind ?? null) : null;
}

/** A draft's content, with the kind it was drafted for. */
export function contentOf(proposal: Proposal): CardContent {
  switch (proposal.kind) {
    case 'vocab':
      return { kind: 'vocab', content: proposal.content };
    case 'grammar':
      return { kind: 'grammar', content: proposal.content };
    case 'question':
      return { kind: 'question', content: proposal.content };
  }
}
