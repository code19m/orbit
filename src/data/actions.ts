import { runTransaction } from 'firebase/firestore';
import * as v from 'valibot';
import type { Schedule, Schedulers } from '~/domain/scheduler';
import type { Settings } from '~/domain/settings';
import { isDenied, isInvalid, RefusedError } from './errors';
import {
  type Approval,
  approveItem,
  type Capture,
  captureItem,
  captureRelated,
  discardItem,
  type Related,
  removeItem,
  restoreItem,
} from './items';
import type { Entry } from './outbox';
import { type ReviewInput, recordReview } from './reviews';
import type { Item } from './schemas';
import { accessRef, type UserStore } from './store';

/**
 * What the learner does most, saved in the background (ADR 0020). An action is plain data, so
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
      approval: Approval;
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

/** The item or card an action changes. Actions on the same one are sent in order. */
export function laneOf(action: Action): string {
  switch (action.kind) {
    case 'related':
      return action.parent.id;
    case 'grade':
      return action.review.card.id;
    default:
      return action.itemId;
  }
}

/**
 * Saves an action, at most once: sent again after its answer was lost, it changes nothing more.
 * Resolves to the ids of the items it added that have left the Inbox since, on another device.
 *
 * Rejects with a {@link RefusedError} when it can never be saved. That takes more than one
 * refusal by the rules, because `permission-denied` is also the answer to every request while
 * App Check has no valid token, and to an account that lost its access; both can pass. The rules
 * mean this action only when they let the account in right after, and then refuse it again.
 */
export async function sendAction(
  store: UserStore,
  entry: Entry<Action>,
  schedulers: () => Promise<Schedulers>,
): Promise<readonly string[]> {
  try {
    return await save(store, entry, schedulers);
  } catch (error) {
    if (isInvalid(error) || error instanceof v.ValiError) throw refusal(error);
    if (!isDenied(error) || !(await isLetIn(store))) throw error;
  }
  try {
    return await save(store, entry, schedulers);
  } catch (error) {
    throw isDenied(error) ? refusal(error) : error;
  }
}

const refusal = (cause: unknown) => new RefusedError('This change cannot be saved.', { cause });

/** Whether the server lets this account in now, asked the way actions are saved. */
async function isLetIn(store: UserStore): Promise<boolean> {
  return (await runTransaction(store.db, (tx) => tx.get(accessRef(store)))).exists();
}

async function save(
  store: UserStore,
  { at, action }: Entry<Action>,
  schedulers: () => Promise<Schedulers>,
): Promise<readonly string[]> {
  switch (action.kind) {
    case 'capture':
      return captureItem(store, action.itemId, action.capture, at);
    case 'related':
      return captureRelated(store, action.parent, action.related, at);
    case 'uncapture':
      await removeItem(store, action.itemId);
      break;
    case 'approve': {
      const { itemId, approval, retention } = action;
      await approveItem(store, itemId, approval, retention, await schedulers(), at);
      break;
    }
    case 'discard':
      await discardItem(store, action.itemId, at);
      break;
    case 'restore':
      await restoreItem(store, action.itemId, action.retention, await schedulers(), at);
      break;
    case 'grade': {
      const scheduler = await (await schedulers()).get(action.retention);
      await recordReview(store, action.review, scheduler, at);
      break;
    }
  }
  return [];
}
