import * as v from 'valibot';
import type { Schedule, Schedulers } from '~/domain/scheduler';
import type { Settings } from '~/domain/settings';
import {
  type Approval,
  approveItem,
  type Capture,
  captureItem,
  captureOnce,
  captureRelated,
  discardItem,
  NotInInboxError,
  type Related,
  removeItem,
  restoreItem,
} from './items';
import type { Entry } from './outbox';
import { type ReviewInput, recordReview } from './reviews';
import type { Item, Topic } from './schemas';
import type { UserStore } from './store';

/**
 * What the learner does most, saved in the background (ADR 0018). An action is plain data, so
 * this device can keep it until the server has it (outbox.ts). One that changes shape in a
 * later version needs another `kind`: a device may still hold the old ones.
 */
export type Action =
  | { kind: 'capture'; itemId: string; capture: Capture }
  /** Undo of a capture. */
  | { kind: 'uncapture'; itemId: string }
  | {
      kind: 'approve';
      itemId: string;
      /** The item as the learner knows it, for a message about it. */
      title: string;
      approval: Omit<Approval, 'newTopics'>;
      /** Topics by name, which may not exist yet. */
      newTopics: readonly string[];
      retention: Settings['retention'];
      /** Learn this too: words of its family, captured once the item is approved. */
      related: readonly Related[];
      siblingKey: string;
    }
  /** The related words of an approved item. */
  | { kind: 'related'; parent: Pick<Item, 'id' | 'siblingKey'>; related: readonly Related[] }
  | { kind: 'discard'; itemId: string; title: string }
  /** Undo of a discard. */
  | { kind: 'restore'; itemId: string; retention: Settings['retention'] }
  | {
      kind: 'grade';
      title: string;
      review: ReviewInput;
      /** The memory target the schedule is made for. */
      retention: number;
      /** The card's schedule after this grade, which the session goes on with. */
      schedule: Schedule;
    };

export type ActionKind = Action['kind'];
export type ActionOf<K extends ActionKind> = Extract<Action, { kind: K }>;

const KINDS: { [K in ActionKind]: true } = {
  capture: true,
  uncapture: true,
  approve: true,
  related: true,
  discard: true,
  restore: true,
  grade: true,
};

const StoredEntry = v.object({
  id: v.string(),
  at: v.date(),
  action: v.looseObject({ kind: v.picklist(Object.keys(KINDS)) }),
});

/** An entry this device kept, or null when this version of Orbit does not know its kind. */
export function parseEntry(stored: unknown): Entry<Action> | null {
  const entry = v.safeParse(StoredEntry, stored);
  // Only `Action`s are ever stored, so a known kind has its own fields.
  return entry.success ? (entry.output as unknown as Entry<Action>) : null;
}

/**
 * What an action must follow: everything done earlier to the same item or card. Approvals also
 * follow each other, since two of them can name the same new topic, which only the first makes.
 */
export function lanesOf(action: Action): string[] {
  switch (action.kind) {
    case 'approve':
      return [action.itemId, 'approvals'];
    case 'related':
      return [action.parent.id];
    case 'grade':
      return [action.review.card.id];
    default:
      return [action.itemId];
  }
}

export interface SendContext {
  /** The learner's topics as they are now. */
  topics: () => Promise<readonly Topic[]>;
  schedulers: () => Promise<Schedulers>;
}

/**
 * Saves an action, at most once. `again` says that an earlier try may be stored already: an
 * item that has left the Inbox is then the result of that try, not of another device.
 */
export async function sendAction(
  store: UserStore,
  { at, action }: Entry<Action>,
  again: boolean,
  context: SendContext,
): Promise<void> {
  try {
    switch (action.kind) {
      case 'capture':
        // The first write is a plain one, which the Inbox listener shows at once.
        await (again
          ? captureOnce(store, action.itemId, action.capture, at)
          : captureItem(store, action.capture, at, action.itemId));
        return;
      case 'uncapture':
        await removeItem(store, action.itemId);
        return;
      case 'approve': {
        const names = action.newTopics;
        const newTopics = names.length > 0 ? { names, known: await context.topics() } : undefined;
        const schedulers = await context.schedulers();
        const approval = { ...action.approval, newTopics };
        await approveItem(store, action.itemId, approval, action.retention, schedulers, at);
        return;
      }
      case 'related':
        await captureRelated(store, action.parent, action.related, at);
        return;
      case 'discard':
        await discardItem(store, action.itemId, at);
        return;
      case 'restore':
        await restoreItem(store, action.itemId, action.retention, await context.schedulers(), at);
        return;
      case 'grade': {
        const scheduler = await (await context.schedulers()).get(action.retention);
        await recordReview(store, action.review, scheduler, at);
        return;
      }
    }
  } catch (error) {
    if (again && error instanceof NotInInboxError) return;
    throw error;
  }
}
