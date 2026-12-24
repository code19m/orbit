import {
  type Accessor,
  createEffect,
  createMemo,
  createSignal,
  onCleanup,
  type Setter,
} from 'solid-js';
import { type Action, lanesOf, parseEntry, type SendContext, sendAction } from '~/data/actions';
import type { Seen } from '~/data/copies';
import { capturedItem, DraftChangedError, NotInInboxError, relatedItems } from '~/data/items';
import { createOutbox, type Entry } from '~/data/outbox';
import { ReviewedElsewhereError } from '~/data/reviews';
import type { Card, Item } from '~/data/schemas';
import type { UserStore } from '~/data/store';
import { quoted, UNDO_FAILED } from '~/features/common';
import type { DeviceStore } from '~/platform';
import { showToast } from '~/ui';

export interface SavesInput {
  store: UserStore;
  device: DeviceStore;
  now: () => Date;
  online: Accessor<boolean>;
  context: SendContext;
  /** The lists as the server has them. */
  lists: {
    inbox: Accessor<Seen<Item[]>>;
    due: Accessor<Seen<Card[]>>;
    fresh: Accessor<Seen<Card[]>>;
  };
  /** Opens an item of the Inbox. */
  openItem: (itemId: string) => void;
}

/**
 * Saves what the learner does in the background (ADR 0018), and gives the lists as the learner
 * left them: an approved item is out of the Inbox, and a graded card has its new schedule,
 * before the server's lists say so.
 */
export interface Saves {
  /** Resolves to false when the server refused the action, which a toast explains. */
  save: (action: Action, at?: Date) => Promise<boolean>;
  /** Waits until everything is saved, at most `ms`; resolves to whether it is. */
  settled: (ms: number) => Promise<boolean>;
  /** Newest first. */
  inbox: Accessor<Item[]>;
  due: Accessor<Card[]>;
  fresh: Accessor<Card[]>;
}

/** The Inbox items an action adds, or null for one that left, by id. */
type InboxChanges = ReadonlyMap<string, Item | null>;
/** Graded cards with their new schedule, by id. */
type CardChanges = ReadonlyMap<string, Card>;

export function createSaves(input: SavesInput): Saves {
  const { lists } = input;

  // What is saved, but not in the server's lists yet: the answer to a save can come before the
  // news of it. Without this, an approved item would come back for a moment.
  const [savedItems, setSavedItems] = createSignal<InboxChanges>(new Map(), { ownedWrite: true });
  const [savedCards, setSavedCards] = createSignal<CardChanges>(new Map(), { ownedWrite: true });

  const outbox = createOutbox<Action>({
    device: input.device,
    prefix: `${input.store.uid}/outbox/`,
    parse: parseEntry,
    lanes: lanesOf,
    send: (entry, again) => sendAction(input.store, entry, again, input.context),
    saved(entry) {
      const { action, at } = entry;
      if (action.kind === 'grade') setSavedCards((cards) => changeCards(cards, [entry]));
      else setSavedItems((items) => changeInbox(items, [entry]));
      if (action.kind === 'approve' && action.related.length > 0) {
        const parent = { id: action.itemId, siblingKey: action.siblingKey };
        void outbox.add({ kind: 'related', parent, related: action.related }, at);
      }
    },
    refused(entry, error) {
      console.error('Orbit:', error);
      explain(entry.action, error);
    },
    now: input.now,
  });
  void outbox.resume();
  createEffect(input.online, (online) => {
    if (online) outbox.retry();
  });
  onCleanup(outbox.stop);

  /** Says what was not saved, and offers the way on. */
  const explain = (action: Action, error: unknown) => {
    const again = { label: 'Try again', onAction: () => void outbox.add(action) };
    switch (action.kind) {
      case 'capture':
        showToast({ message: notSaved(action.capture.text), action: again });
        return;
      case 'related':
        showToast({ message: 'Could not add the related words to your Inbox.', action: again });
        return;
      case 'uncapture':
        showToast({ message: UNDO_FAILED });
        return;
      case 'restore':
        showToast({ message: 'Could not undo. You can restore the item in the Library.' });
        return;
      case 'grade':
        showToast({
          message:
            error instanceof ReviewedElsewhereError
              ? `${quoted(action.title)} was practised on another device.`
              : notSaved(action.title),
        });
        return;
      case 'approve':
      case 'discard':
        if (error instanceof NotInInboxError) {
          showToast({ message: `${quoted(action.title)} was handled on another device.` });
        } else if (error instanceof DraftChangedError) {
          showToast({
            message: `${quoted(action.title)} changed on another device.`,
            action: { label: 'Open', onAction: () => input.openItem(action.itemId) },
          });
        } else {
          showToast({ message: notSaved(action.title), action: again });
        }
    }
  };

  // A saved change is dropped once the server's list shows it.
  createEffect(
    () => ({ ...lists.inbox(), saved: savedItems() }),
    ({ value, live, saved }) => {
      if (!live || saved.size === 0) return;
      const listed = new Set(value.map((item) => item.id));
      dropFrom(setSavedItems, (item, id) => (item !== null) === listed.has(id));
    },
  );
  createEffect(
    () => ({ seen: [lists.due(), lists.fresh()], saved: savedCards() }),
    ({ seen, saved }) => {
      if (saved.size === 0 || !seen.every((list) => list.live)) return;
      const listed = seen.flatMap((list) => list.value);
      dropFrom(
        setSavedCards,
        (card) => !listed.some((each) => each.id === card.id && each.fsrs.reps < card.fsrs.reps),
      );
    },
  );

  const inboxChanges = createMemo(() => changeInbox(savedItems(), outbox.waiting()));
  const cardChanges = createMemo(() => changeCards(savedCards(), outbox.waiting()));

  return {
    save: outbox.add,
    settled: (ms) =>
      Promise.race([
        outbox.settled().then(() => true),
        new Promise<boolean>((done) => setTimeout(() => done(false), ms)),
      ]),
    inbox: createMemo(() => {
      const listed = lists.inbox().value;
      const changes = inboxChanges();
      if (changes.size === 0) return listed;
      const ids = new Set(listed.map((item) => item.id));
      const added = [...changes.values()].filter((item) => item !== null && !ids.has(item.id));
      return [...(added as Item[]), ...listed.filter((item) => changes.get(item.id) !== null)].sort(
        (a, b) => b.createdAt.getTime() - a.createdAt.getTime(),
      );
    }),
    due: createMemo(() => {
      const listed = lists.due().value;
      const changes = cardChanges();
      if (changes.size === 0) return listed;
      const ids = new Set(listed.map((card) => card.id));
      const added = [...changes.values()].filter((card) => !ids.has(card.id));
      return [...listed.map((card) => changes.get(card.id) ?? card), ...added];
    }),
    fresh: createMemo(() => {
      const listed = lists.fresh().value;
      const changes = cardChanges();
      return changes.size === 0 ? listed : listed.map((card) => changes.get(card.id) ?? card);
    }),
  };
}

/** The items a capture adds. Made once for each, so the rows that show them stay as they are. */
const made = new WeakMap<Entry<Action>, readonly Item[]>();

function itemsOf(entry: Entry<Action>): readonly Item[] {
  const known = made.get(entry);
  if (known !== undefined) return known;
  const { action, at } = entry;
  const items =
    action.kind === 'capture'
      ? [capturedItem(action.itemId, action.capture, at) ?? []].flat()
      : action.kind === 'related'
        ? relatedItems(action.parent, action.related, at)
        : [];
  made.set(entry, items);
  return items;
}

/** `changes`, and what `entries` do to the Inbox after them. */
function changeInbox(changes: InboxChanges, entries: readonly Entry<Action>[]): InboxChanges {
  const next = new Map(changes);
  for (const entry of entries) {
    const { action } = entry;
    switch (action.kind) {
      case 'capture':
      case 'related':
        for (const item of itemsOf(entry)) next.set(item.id, item);
        break;
      case 'approve':
      case 'discard':
      case 'uncapture':
        next.set(action.itemId, null);
        break;
      case 'restore':
        next.delete(action.itemId);
        break;
      case 'grade':
        break;
    }
  }
  return next;
}

/** `changes`, and what the grades in `entries` do to their cards after them. */
function changeCards(changes: CardChanges, entries: readonly Entry<Action>[]): CardChanges {
  const next = new Map(changes);
  for (const { action } of entries) {
    if (action.kind !== 'grade') continue;
    const { card } = action.review;
    next.set(card.id, { ...card, fsrs: action.schedule, rotation: card.rotation + 1 });
  }
  return next;
}

/** Removes the changes that are `done`. */
function dropFrom<V>(
  set: Setter<ReadonlyMap<string, V>>,
  done: (change: V, id: string) => boolean,
): void {
  set((changes) => {
    const left = new Map([...changes].filter(([id, change]) => !done(change, id)));
    return left.size === changes.size ? changes : left;
  });
}

const notSaved = (title: string) => `Could not save ${quoted(title)}.`;
