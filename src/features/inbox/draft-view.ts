import type { Item } from '~/data/schemas';
import type { Proposal } from '~/domain/content';
import { draftStatus } from '~/domain/draft';
import type { CardContent } from '~/domain/edit';
import type { ItemKind } from '~/domain/model';
import { AI_MESSAGES, draftErrorMessage } from '~/features/common';

/**
 * What the learner sees of an item's draft (screens.md §6): being written, ready, waiting for
 * an automatic retry, or failed with a reason and Try again.
 */
export type DraftView =
  | { state: 'writing' }
  | { state: 'ready'; proposal: Proposal }
  | { state: 'waiting'; reason: string }
  | { state: 'failed'; reason: string };

export function draftView(item: Item, now: Date): DraftView {
  const { draft } = item;
  switch (draftStatus(draft, now)) {
    case 'pending':
    case 'generating':
      return { state: 'writing' };
    case 'ready':
      // A stored proposal that no longer passes its schema reads as none; it is drafted again.
      return draft.proposal
        ? { state: 'ready', proposal: draft.proposal }
        : { state: 'failed', reason: AI_MESSAGES['invalid-output'] };
    case 'failed': {
      const reason = draftErrorMessage(draft.error);
      // An abandoned claim has no automatic attempt left, like a draft with no retry time.
      const waiting = draft.state === 'failed' && draft.retryAt !== null;
      return { state: waiting ? 'waiting' : 'failed', reason };
    }
  }
}

/** The kind once it is known: chosen by the learner, or found by the AI's draft. */
export function knownKind(item: Item): ItemKind | null {
  return item.kind ?? item.draft.proposal?.kind ?? null;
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
