import { type CardsPage, cardsAhead, NEW_CARDS_LIMIT, newCardsAfter } from '~/data/cards';
import { keepSame } from '~/data/copies';
import type { PracticeItems } from '~/data/practice-items';
import type { Card, Item } from '~/data/schemas';
import type { UserStore } from '~/data/store';
import type { Schedulers } from '~/domain/scheduler';
import { type Choice, interleave, type Reason } from '~/domain/session';
import { type Entry, orderCards, toEntry } from './order';
import { type Turn, turnFor } from './session';

/** What a session follows while it runs: it changes as cards are graded, here or elsewhere. */
export interface DeckInputs {
  /** Practised cards due by the end of tomorrow. */
  due: readonly Card[];
  /** The first page of new cards, of the session's topic. */
  fresh: readonly Card[];
  /** How many new cards are learned at once (Settings). */
  newCards: number;
  schedulers: Schedulers;
}

export interface DeckOptions {
  store: UserStore;
  /** Only cards with this topic; undefined means all topics. */
  topicId: string | undefined;
  /** The inputs as they are now; waits until the server has sent them. */
  inputs: () => Promise<DeckInputs>;
  /** The inputs as this device knows them, which can be old; undefined when it knows none. */
  known: () => Promise<DeckInputs | undefined>;
  items: Pick<PracticeItems, 'read' | 'kept'>;
  now: () => Date;
}

/**
 * The cards of one session (learning-model.md §7): what it can show next, what waits in its
 * queue and what it has shown. It has no end of its own: once the due and new cards are used
 * up, it reads the cards that are not due yet, a page at a time.
 */
export interface Deck {
  /**
   * The next cards, at most `count`, each with its item's content; empty when none is left now.
   * `previous` is the card they will follow. They join the session only with {@link Deck.take}.
   * When a read fails, nothing has changed, and the call can be repeated. Once `signal` aborts,
   * the call rejects, reads nothing more and changes nothing.
   */
  next: (count: number, previous: Card | undefined, signal: AbortSignal) => Promise<Turn[]>;
  /**
   * A card to open with, from what this device keeps (ADR 0020), so nothing waits for the
   * server; undefined when it keeps none of those that come first.
   */
  first: () => Promise<Turn | undefined>;
  /** The next cards from what this device keeps, for when the server's cannot come. */
  kept: (count: number, previous: Card | undefined) => Promise<Turn[]>;
  /**
   * What this device keeps can be old. This gives the turns of {@link Deck.first} and
   * {@link Deck.kept} as the server has them, once it has answered: the same object when nothing
   * changed, null when the card was practised elsewhere or left practice.
   */
  check: (turns: readonly Turn[]) => Promise<ReadonlyMap<Turn, Turn | null>>;
  /** Cards join the queue, except those that did already. Returns the ones that joined. */
  take: (turns: readonly Turn[]) => Turn[];
  /** A grade was stored. `card` has its new schedule; `comesBack` when it joins the queue again. */
  graded: (card: Card, comesBack: boolean) => void;
  /** Leaves a card out of the rest of the session, because it cannot be practised here. */
  skip: (card: Card) => void;
  /**
   * How many cards of `queue`, and of those still to join it, are left up to the last one that
   * was due when the session started. 0 once all of them are done.
   */
  dueAhead: (queue: readonly Card[]) => number;
}

/** Pages of new cards a session reads after the first one, at most: 200 cards. */
const MORE_NEW_PAGES = 4;

/** The place of each reason in the order practice takes cards (domain/session.ts). */
const PLACE: Readonly<Record<Reason, number>> = {
  due: 0,
  new: 1,
  ahead: 2,
  'more-new': 3,
  early: 4,
};

/** Each card once: the copy with the most reviews, else the one from the later list. */
function newest(...lists: Iterable<Card>[]): Card[] {
  const byId = new Map<string, Card>();
  for (const list of lists) {
    for (const card of list) {
      const known = byId.get(card.id);
      if (known === undefined || card.fsrs.reps >= known.fsrs.reps) byId.set(card.id, card);
    }
  }
  return [...byId.values()];
}

const byId = <T extends { id: string }>(entries: readonly T[]) =>
  new Map(entries.map((entry) => [entry.id, entry]));

/** Cards that no list has yet: their place in the order, how to read them, and to keep them. */
interface Unread {
  place: number;
  read: () => Promise<CardsPage>;
  keep: (page: CardsPage) => void;
}

export function createDeck(options: DeckOptions): Deck {
  const { store, topicId } = options;
  // Cards read for this session only, and the cards it graded, with their new schedule: the
  // shared lists may show a grade a moment later, or not at all once the card is due elsewhen.
  const held = new Map<string, Card>();
  const shown = new Map<string, string>();
  const waiting = new Set<string>();
  const skipped = new Set<string>();
  // The cards that were due when the session started and are not done yet.
  let dueAtStart = new Set<string>();
  let inputs: DeckInputs | undefined;
  let synced = false;
  // The last page read of cards not due yet, and of new cards after the shared page.
  let aheadPage: CardsPage | undefined;
  let freshPage: CardsPage | undefined;
  let freshPages = 0;

  const order = (current: DeckInputs): Choice<Entry>[] =>
    orderCards({
      cards: newest(held.values(), current.fresh, current.due).filter(
        (card) => !skipped.has(card.id),
      ),
      topicId,
      now: options.now(),
      newCards: current.newCards,
      shown,
      waiting,
      schedulers: current.schedulers,
    });

  const hold = (cards: readonly Card[]) => {
    for (const card of newest([...held.values()], cards)) held.set(card.id, card);
  };

  /** Reads the new cards that follow the ones at hand; undefined when no more follow. */
  const moreFresh = (current: DeckInputs): (() => Promise<CardsPage>) | undefined => {
    if (freshPage !== undefined) return freshPages < MORE_NEW_PAGES ? freshPage.next : undefined;
    const last = current.fresh.at(-1);
    if (last === undefined || current.fresh.length < NEW_CARDS_LIMIT) return undefined;
    return () => newCardsAfter(store, last, { topicId });
  };

  /** The first cards in the order that still have to be read, if any. */
  const unread = (current: DeckInputs, choices: readonly Choice[]): Unread | undefined => {
    // Sibling groups can fill a page of new cards with few that can be shown, so read on.
    const noneNew = !choices.some(({ reason }) => reason === 'new' || reason === 'more-new');
    const readFresh = current.newCards > 0 && noneNew ? moreFresh(current) : undefined;
    if (readFresh !== undefined) {
      return {
        place: PLACE.new,
        read: readFresh,
        keep: (page) => {
          freshPage = page;
          freshPages += 1;
        },
      };
    }
    const readAhead =
      aheadPage === undefined
        ? () => cardsAhead(store, options.now(), { topicId })
        : aheadPage.next;
    if (readAhead === undefined) return undefined;
    return {
      // Until the first page is read, a list may already hold some of these cards.
      place: aheadPage === undefined ? PLACE.ahead : PLACE['more-new'],
      read: readAhead,
      keep: (page) => {
        aheadPage = page;
      },
    };
  };

  const skip = (card: Card) => {
    skipped.add(card.id);
    waiting.delete(card.id);
    dueAtStart.delete(card.id);
  };

  /** Takes the due cards of the lists as the ones the session starts with, and the queue's. */
  const startWith = (current: DeckInputs, choices: readonly Choice[]) => {
    inputs = current;
    const due = choices.filter((choice) => choice.reason === 'due').map(({ card }) => card.id);
    dueAtStart = new Set([...due, ...[...dueAtStart].filter((id) => waiting.has(id))]);
  };

  /** The cards with their items' content, in an order that mixes kinds and topics. */
  const arrange = (
    cards: readonly Entry[],
    items: ReadonlyMap<string, Item>,
    previous: Card | undefined,
  ) =>
    interleave(cards, previous && toEntry(previous)).map(({ stored }) => ({
      card: stored,
      turn: turnFor(stored, items.get(stored.itemId)),
    }));

  /** What this device could show now, and the reason that comes first with the server's cards. */
  const atHand = async () => {
    const [current, items] = await Promise.all([options.known(), options.items.kept()]);
    if (current === undefined) return { choices: [], items };
    const choices = order(current);
    if (inputs === undefined) startWith(current, choices);
    inputs = current;
    return {
      reason: choices[0]?.reason,
      items,
      choices: choices.filter(
        // A card for a later reason comes only when no other is left, which this device cannot
        // tell: it knows only the cards that come soon.
        ({ card: { stored }, reason }) =>
          PLACE[reason] <= PLACE.ahead && turnFor(stored, items.get(stored.itemId)) !== null,
      ),
    };
  };

  return {
    first: async () => {
      const { choices, items, reason } = await atHand();
      const found = choices.find((choice) => choice.reason === reason)?.card.stored;
      return (found && turnFor(found, items.get(found.itemId))) ?? undefined;
    },
    kept: async (count, previous) => {
      const { choices, items } = await atHand();
      const cards = choices.slice(0, count).map((choice) => choice.card);
      return arrange(cards, items, previous).flatMap(({ turn }) => turn ?? []);
    },
    check: async (turns) => {
      const [current, items] = await Promise.all([
        options.inputs(),
        options.items.read(turns.map((turn) => turn.card.itemId)),
      ]);
      const listed = byId(newest(current.fresh, current.due));
      const read = byId(items);
      return new Map(
        turns.map((turn) => {
          const { card } = turn;
          const same = listed.get(card.id)?.fsrs.reps === card.fsrs.reps;
          const now = same ? turnFor(card, read.get(card.itemId)) : null;
          return [turn, now && keepSame(turn, now)];
        }),
      );
    },
    next: async (count, previous, signal) => {
      for (;;) {
        const current = await options.inputs();
        signal.throwIfAborted();
        inputs = current;
        const choices = order(current);
        if (!synced) startWith(current, choices);
        synced = true;
        // Cards at hand never wait for a read, as long as no card to be read comes before them.
        const missing = unread(current, choices);
        const ready = choices
          .filter((choice) => missing === undefined || PLACE[choice.reason] < missing.place)
          .slice(0, count)
          .map((choice) => choice.card);
        if (ready.length === 0) {
          if (missing === undefined) return [];
          const page = await missing.read();
          signal.throwIfAborted();
          hold(page.cards);
          missing.keep(page);
          continue;
        }
        const items = await options.items.read(ready.map((card) => card.stored.itemId));
        signal.throwIfAborted();
        const turns = arrange(ready, byId(items), previous).flatMap(({ card, turn }) => {
          // Its item was archived meanwhile or cannot be read; the card stays due.
          if (turn === null) skip(card);
          return turn ?? [];
        });
        if (turns.length > 0) return turns;
      }
    },
    take: (turns) =>
      turns.filter(({ card }) => {
        // The server's cards and those of this device can arrive in the same moment.
        const sibling = shown.get(card.siblingKey);
        if (waiting.has(card.id) || (sibling !== undefined && sibling !== card.id)) return false;
        shown.set(card.siblingKey, card.id);
        waiting.add(card.id);
        return true;
      }),
    graded: (card, comesBack) => {
      hold([card]);
      dueAtStart.delete(card.id);
      if (!comesBack) waiting.delete(card.id);
    },
    skip,
    dueAhead: (queue) => {
      const left = dueAtStart;
      if (inputs === undefined || left.size === 0) return 0;
      const later = order(inputs).filter(
        (choice) => choice.reason === 'due' && left.has(choice.card.id),
      ).length;
      return later > 0 ? queue.length + later : queue.findLastIndex((c) => left.has(c.id)) + 1;
    },
  };
}
