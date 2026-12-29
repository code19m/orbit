import { type Action, laneOf } from '~/data/actions';
import type { RefusedError } from '~/data/errors';
import { DraftChangedError, NotInInboxError } from '~/data/items';
import type { Entry } from '~/data/outbox';
import { ReviewedElsewhereError } from '~/data/reviews';
import { quoted, UNDO_FAILED } from '~/features/common';
import { showToast, type ToastOptions } from '~/ui';

export interface RefusalsInput {
  /** Sends what the learner wants to try again. */
  again: (entries: readonly Entry<Action>[]) => void;
  /** Opens the Inbox, or one of its items. */
  openInbox: (itemId?: string) => void;
}

/** Tells the learner what the server refused to save, and offers the way on. */
export interface Refusals {
  add: (entry: Entry<Action>, error: RefusedError) => void;
  stop: () => void;
}

/** Why an action was refused. Of more than two toasts only the last stay, which have a way on. */
const REASONS = ['practised', 'handled', 'changed', 'failed'] as const;
type Reason = (typeof REASONS)[number];

function reasonOf(error: RefusedError): Reason {
  if (error instanceof ReviewedElsewhereError) return 'practised';
  if (error instanceof NotInInboxError) return 'handled';
  if (error instanceof DraftChangedError) return 'changed';
  return 'failed';
}

const NOUNS = { practised: 'cards', handled: 'items', changed: 'items' } as const;

/** How long after the last of several refusals the toasts tell of them. */
const TOGETHER_MS = 300;

/**
 * After practice on two devices without a connection many actions are refused at once, and only
 * two toasts show at a time. So those with the same reason share one.
 */
export function createRefusals(input: RefusalsInput): Refusals {
  let refused: { reason: Reason; entry: Entry<Action> }[] = [];
  let timer: ReturnType<typeof setTimeout> | undefined;

  const tell = () => {
    const all = refused;
    refused = [];
    for (const reason of REASONS) {
      const entries = all.flatMap((each) => (each.reason === reason ? each.entry : []));
      const [first] = entries;
      // Nothing else tells the learner, who may have gone to another window since.
      if (first !== undefined) showToast({ ...toastFor(reason, first, entries), untilSeen: true });
    }
  };

  const toastFor = (
    reason: Reason,
    first: Entry<Action>,
    entries: readonly Entry<Action>[],
  ): ToastOptions => {
    if (reason === 'failed') return entries.length === 1 ? failed(first) : allFailed(entries);
    // One card can be graded more than once: the learner hears of it once.
    const itemIds = new Set(entries.map((entry) => laneOf(entry.action)));
    const one = itemIds.size === 1;
    const which = one ? nameOf(first.action) : `${itemIds.size} ${NOUNS[reason]}`;
    if (reason !== 'changed') {
      return { message: `${which} ${one ? 'was' : 'were'} ${reason} on another device.` };
    }
    return {
      message: `${which} changed on another device.`,
      action: one
        ? { label: 'Open', onAction: () => input.openInbox(laneOf(first.action)) }
        : { label: 'Open Inbox', onAction: () => input.openInbox() },
    };
  };

  const allFailed = (entries: readonly Entry<Action>[]): ToastOptions => ({
    message: `Could not save ${entries.length} changes.`,
    action: { label: 'Try again', onAction: () => input.again(entries) },
  });

  const failed = (entry: Entry<Action>): ToastOptions => {
    const { action } = entry;
    const again = { label: 'Try again', onAction: () => input.again([entry]) };
    switch (action.kind) {
      case 'capture':
        return { message: `Could not save ${quoted(action.capture.text)}.`, action: again };
      case 'approve':
      case 'discard':
        return { message: `Could not save ${quoted(action.title)}.`, action: again };
      case 'grade':
        return { message: `Could not save ${quoted(action.title)}.` };
      case 'related':
        return { message: 'Could not add the related words to your Inbox.', action: again };
      case 'uncapture':
        return { message: UNDO_FAILED };
      case 'restore':
        return { message: 'Could not undo. You can restore the item in the Library.' };
    }
  };

  return {
    add(entry, error) {
      refused.push({ reason: reasonOf(error), entry });
      clearTimeout(timer);
      timer = setTimeout(tell, TOGETHER_MS);
    },
    stop: () => clearTimeout(timer),
  };
}

const nameOf = (action: Action) => ('title' in action ? quoted(action.title) : 'The item');
