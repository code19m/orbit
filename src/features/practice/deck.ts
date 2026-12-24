import { type CardsPage, cardsAhead, NEW_CARDS_LIMIT, newCardsAfter } from '~/data/cards';
import { readItems } from '~/data/items';
import type { Card } from '~/data/schemas';
import type { UserStore } from '~/data/store';
import type { Schedulers } from '~/domain/scheduler';
import { type Choice, interleave, type Reason } from '~/domain/session';
import { type Entry, orderCards, toEntry } from './order';
import { type Turn, turnFor } from './session';

/** What a session follows while it runs: it changes as cards are graded, here or elsewhere. */
export interface DeckInputs {
  /** Practised cards due by the end of today. */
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
  /** The inputs as they are now; waits until they have loaded. */
  inputs: () => Promise<DeckInputs>;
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
  /** Cards from {@link Deck.next} joined the queue. */
  take: (turns: readonly Turn[]) => void;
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
  let dueAtStart: Set<string> | undefined;
  let inputs: DeckInputs | undefined;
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
    dueAtStart?.delete(card.id);
  };

  return {
    next: async (count, previous, signal) => {
      for (;;) {
        const current = await options.inputs();
        signal.throwIfAborted();
        inputs = current;
        const choices = order(current);
        dueAtStart ??= new Set(
          choices.filter((choice) => choice.reason === 'due').map((choice) => choice.card.id),
        );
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
        const cards = interleave(ready, previous && toEntry(previous)).map((entry) => entry.stored);
        const items = await readItems(
          store,
          cards.map((card) => card.itemId),
        );
        signal.throwIfAborted();
        const byId = new Map(items.map((item) => [item.id, item]));
        const turns = cards.flatMap((card) => {
          const turn = turnFor(card, byId.get(card.itemId));
          // Its item was archived meanwhile or cannot be read; the card stays due.
          if (turn === null) skip(card);
          return turn ?? [];
        });
        if (turns.length > 0) return turns;
      }
    },
    take: (turns) => {
      for (const { card } of turns) {
        shown.set(card.siblingKey, card.id);
        waiting.add(card.id);
      }
    },
    graded: (card, comesBack) => {
      hold([card]);
      dueAtStart?.delete(card.id);
      if (!comesBack) waiting.delete(card.id);
    },
    skip,
    dueAhead: (queue) => {
      const left = dueAtStart;
      if (left === undefined || inputs === undefined || left.size === 0) return 0;
      const later = order(inputs).filter(
        (choice) => choice.reason === 'due' && left.has(choice.card.id),
      ).length;
      return later > 0 ? queue.length + later : queue.findLastIndex((c) => left.has(c.id)) + 1;
    },
  };
}
