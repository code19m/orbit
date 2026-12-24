import { type Accessor, createEffect, createSignal, onCleanup } from 'solid-js';
import { type Action, laneOf, parseEntry, sendAction } from '~/data/actions';
import type { Seen } from '~/data/copies';
import { capturedItem, NotInInboxError, relatedItems } from '~/data/items';
import type { Source } from '~/data/live';
import { createOutbox, type Entry } from '~/data/outbox';
import type { Card, Item } from '~/data/schemas';
import type { UserStore } from '~/data/store';
import type { Schedulers } from '~/domain/scheduler';
import type { DeviceStore } from '~/platform';
import { createRefusals, type RefusalsInput } from './refusals';

export interface SavesInput extends Pick<RefusalsInput, 'openInbox'> {
  store: UserStore;
  device: DeviceStore;
  now: () => Date;
  online: Accessor<boolean>;
  schedulers: () => Promise<Schedulers>;
  /** Resolves once the session has a valid token, which every save needs. */
  validToken: () => Promise<void>;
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
  /** Whether the server has not taken one of them for a while. */
  failing: Accessor<boolean>;
  /**
   * Waits until everything on this device is saved, also from other tabs, at most `ms`.
   * Resolves to how many actions are not.
   */
  settled: (ms: number) => Promise<number>;
  /** Resolves once the server has what was done to an item: to false when it was refused. */
  sent: (itemId: string) => Promise<boolean>;
  /** Removes the actions that are not saved: the learner gave them up. */
  drop: () => Promise<void>;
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
  const [failing, setFailing] = createSignal(false);

  /** The server has this, whatever its lists still say. */
  const known = (entry: Entry<Action>) => {
    for (const list of lists) list.saved(entry);
  };
  /** The server says that this item is not in the Inbox. */
  const leftInbox = (entry: Entry<Action>, itemId: string) =>
    known({ ...entry, action: { kind: 'discard', itemId, title: '' } });

  const outbox = createOutbox<Action, readonly string[]>({
    device: input.device,
    uid: input.store.uid,
    parse: parseEntry,
    lane: laneOf,
    async send(entry) {
      await input.validToken();
      return sendAction(input.store, entry, input.schedulers);
    },
    saved(entry, left) {
      const { action, at } = entry;
      if (action.kind === 'approve' && action.related.length > 0) {
        // The related words are not saved yet: from here on they are an action of their own.
        known({ ...entry, action: { ...action, related: [] } });
        const parent = { id: action.itemId, siblingKey: action.siblingKey };
        void outbox.add({ kind: 'related', parent, related: action.related }, at);
      } else {
        known(entry);
        for (const itemId of left) leftInbox(entry, itemId);
      }
    },
    refused(entry, error) {
      console.error('Orbit:', error);
      if (error instanceof NotInInboxError) leftInbox(entry, laneOf(entry.action));
      refusals.add(entry, error);
    },
    changed() {
      setUnsaved(outbox.waiting().length);
      setFailing(outbox.failing());
      for (const list of lists) list.show();
    },
    now: input.now,
  });
  const refusals = createRefusals({
    again: (entries) => {
      for (const { action, at } of entries) void outbox.add(action, at);
    },
    openInbox: input.openInbox,
  });
  onCleanup(refusals.stop);
  void outbox.resume();
  createEffect(input.online, (online) => {
    if (online) outbox.retry();
  });
  onCleanup(outbox.stop);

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
    failing,
    async settled(ms) {
      await outbox.resume();
      await Promise.race([outbox.settled(), new Promise((done) => setTimeout(done, ms))]);
      return outbox.waiting().length;
    },
    sent: outbox.sent,
    drop: outbox.drop,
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
