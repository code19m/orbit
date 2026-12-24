import { type Accessor, createEffect, createSignal, onCleanup } from 'solid-js';
import { type Action, laneOf, parseEntry, sendAction } from '~/data/actions';
import type { Seen } from '~/data/copies';
import { capturedItem, DraftChangedError, NotInInboxError, relatedItems } from '~/data/items';
import type { Source } from '~/data/live';
import { createOutbox, type Entry } from '~/data/outbox';
import { ReviewedElsewhereError } from '~/data/reviews';
import type { Card, Item } from '~/data/schemas';
import type { UserStore } from '~/data/store';
import type { Schedulers } from '~/domain/scheduler';
import { quoted, UNDO_FAILED } from '~/features/common';
import type { DeviceStore } from '~/platform';
import { showToast } from '~/ui';

export interface SavesInput {
  store: UserStore;
  device: DeviceStore;
  now: () => Date;
  online: Accessor<boolean>;
  schedulers: () => Promise<Schedulers>;
  /** Opens an item of the Inbox. */
  openItem: (itemId: string) => void;
}

/**
 * Saves what the learner does in the background (ADR 0020), and gives the server's lists as the
 * learner left them: an approved item is out of the Inbox, and a graded card has its new
 * schedule, before the server says so.
 */
export interface Saves {
  /** Resolves to false when the server refused the action, which a toast explains. */
  save: (action: Action, at?: Date) => Promise<boolean>;
  /** How many actions the server does not have yet. */
  unsaved: Accessor<number>;
  /** Waits until everything is saved, at most `ms`; resolves to how many actions are not. */
  settled: (ms: number) => Promise<number>;
  /** The items in the Inbox, oldest first. */
  inbox: ListChange<Item>;
  /** Practised cards; one graded here is among them, whenever it is due. */
  due: ListChange<Card>;
  /** New cards; one graded here has its schedule until the server's list leaves it out. */
  fresh: ListChange<Card>;
}

type ListChange<T> = (source: Source<Seen<T[]>>) => Source<Seen<T[]>>;

/** How a list shows what the learner did before the server's list has it. */
interface Overlay<T, C> {
  /** Adds what an entry changes, by the id of the item or card. */
  add: (changes: Map<string, C>, entry: Entry<Action>) => void;
  /** Whether the server's list has a change. */
  has: (listed: ReadonlyMap<string, T>, change: C, id: string) => boolean;
  /** The list with the changes. */
  apply: (listed: readonly T[], changes: ReadonlyMap<string, C>) => T[];
}

export function createSaves(input: SavesInput): Saves {
  /** The lists on screen: each hears what was saved, then that something changed. */
  const lists = new Set<{ saved: (entry: Entry<Action>) => void; show: () => void }>();
  const [unsaved, setUnsaved] = createSignal(0);

  const outbox = createOutbox<Action>({
    device: input.device,
    prefix: `${input.store.uid}/outbox/`,
    parse: parseEntry,
    lane: laneOf,
    send: (entry, again) => sendAction(input.store, entry, again, input.schedulers),
    saved(entry) {
      const { action, at } = entry;
      const related = action.kind === 'approve' ? action.related : [];
      if (action.kind !== 'approve' || related.length === 0) {
        for (const list of lists) list.saved(entry);
        return;
      }
      // The related words are not saved yet: from here on they are an action of their own.
      const approved = { ...entry, action: { ...action, related: [] } };
      for (const list of lists) list.saved(approved);
      const parent = { id: action.itemId, siblingKey: action.siblingKey };
      void outbox.add({ kind: 'related', parent, related }, at);
    },
    refused(entry, error) {
      console.error('Orbit:', error);
      explain(entry.action, error);
    },
    changed() {
      setUnsaved(outbox.waiting().length);
      for (const list of lists) list.show();
    },
    now: input.now,
  });
  void outbox.resume();
  createEffect(input.online, (online) => {
    if (online) outbox.retry();
  });
  onCleanup(outbox.stop);

  // A card practised on two devices without a connection keeps the grade that arrives first.
  // After such a session many are refused at once: one toast counts them.
  let elsewhere: string[] = [];
  let telling: ReturnType<typeof setTimeout> | undefined;
  const practisedElsewhere = (title: string) => {
    elsewhere.push(title);
    clearTimeout(telling);
    telling = setTimeout(() => {
      const count = elsewhere.length;
      elsewhere = [];
      showToast({
        message:
          count === 1
            ? `${quoted(title)} was practised on another device.`
            : `${count} cards were practised on another device.`,
      });
    }, TOGETHER_MS);
  };
  onCleanup(() => clearTimeout(telling));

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
        if (error instanceof ReviewedElsewhereError) practisedElsewhere(action.title);
        else showToast({ message: notSaved(action.title) });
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

  const overlay =
    <T extends { id: string }, C>({ add, has, apply }: Overlay<T, C>): ListChange<T> =>
    (source) =>
    (next, error) => {
      let list: Seen<T[]> | undefined;
      // What the server has, but its list has not: the answer to a save can come before the
      // news of it. Without this, an approved item would come back for a moment.
      const unseen = new Map<string, C>();
      const show = () => {
        if (list === undefined) return;
        const { value, live } = list;
        if (live && unseen.size > 0) {
          const listed = new Map(value.map((entry) => [entry.id, entry]));
          for (const [id, change] of unseen) if (has(listed, change, id)) unseen.delete(id);
        }
        const changes = new Map(unseen);
        for (const entry of outbox.waiting()) add(changes, entry);
        next(changes.size === 0 ? list : { value: apply(value, changes), live });
      };
      const own = { saved: (entry: Entry<Action>) => add(unseen, entry), show };
      lists.add(own);
      const stop = source((seen) => {
        list = seen;
        show();
      }, error);
      return () => {
        lists.delete(own);
        stop();
      };
    };

  return {
    save: outbox.add,
    unsaved,
    async settled(ms) {
      await Promise.race([outbox.settled(), new Promise((done) => setTimeout(done, ms))]);
      return outbox.waiting().length;
    },
    inbox: overlay(INBOX),
    due: overlay(DUE),
    fresh: overlay(FRESH),
  };
}

/** An item that is in the Inbox now, or null for one that left it. */
const INBOX: Overlay<Item, Item | null> = {
  add(changes, entry) {
    const { action } = entry;
    switch (action.kind) {
      case 'approve':
      case 'discard':
      case 'uncapture':
        changes.set(action.itemId, null);
        break;
      case 'restore':
        changes.delete(action.itemId);
        break;
    }
    for (const item of itemsOf(entry)) changes.set(item.id, item);
  },
  has: (listed, item, id) => listed.has(id) === (item !== null),
  apply(listed, changes) {
    const known = new Set(listed.map((item) => item.id));
    const added = [...changes.values()].flatMap((item) =>
      item === null || known.has(item.id) ? [] : [item],
    );
    const left = listed.filter((item) => changes.get(item.id) !== null);
    return [...left, ...added].sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());
  },
};

/** A graded card with its new schedule. A list that has no older version of it needs no change. */
const GRADED: Pick<Overlay<Card, Card>, 'add' | 'has'> = {
  add(changes, { action }) {
    if (action.kind !== 'grade') return;
    const { card } = action.review;
    changes.set(card.id, { ...card, fsrs: action.schedule, rotation: card.rotation + 1 });
  },
  has(listed, card, id) {
    const stored = listed.get(id);
    return stored === undefined || stored.fsrs.reps >= card.fsrs.reps;
  },
};

const FRESH: Overlay<Card, Card> = {
  ...GRADED,
  apply: (listed, changes) => listed.map((card) => changes.get(card.id) ?? card),
};

const DUE: Overlay<Card, Card> = {
  ...GRADED,
  apply(listed, changes) {
    const known = new Set(listed.map((card) => card.id));
    const added = [...changes.values()].filter((card) => !known.has(card.id));
    return [...FRESH.apply(listed, changes), ...added];
  },
};

/** The items an entry adds. Made once for each, so the rows that show them stay as they are. */
const made = new WeakMap<Entry<Action>, readonly Item[]>();

function itemsOf(entry: Entry<Action>): readonly Item[] {
  const known = made.get(entry);
  if (known !== undefined) return known;
  const items = newItems(entry);
  made.set(entry, items);
  return items;
}

function newItems({ action, at }: Entry<Action>): Item[] {
  switch (action.kind) {
    case 'capture': {
      const item = capturedItem(action.itemId, action.capture, at);
      return item === null ? [] : [item];
    }
    case 'approve':
      return relatedItems({ id: action.itemId, siblingKey: action.siblingKey }, action.related, at);
    case 'related':
      return relatedItems(action.parent, action.related, at);
    default:
      return [];
  }
}

const notSaved = (title: string) => `Could not save ${quoted(title)}.`;

/** How long after the last of several refused grades one toast tells of them. */
const TOGETHER_MS = 500;
