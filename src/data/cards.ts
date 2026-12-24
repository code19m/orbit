import {
  documentId,
  getDocsFromServer,
  limit,
  orderBy,
  type Query,
  type QueryConstraint,
  type QueryStartAtConstraint,
  query,
  startAfter,
  where,
} from 'firebase/firestore';
import { NEW_CARD_LIMITS } from '~/domain/settings';
import { parseDocs, queryStream, type Source } from './live';
import { type Card, parseCard } from './schemas';
import { cardsRef, type UserStore } from './store';

/**
 * Cards for practice. A listener reads every matching card when it starts, on each app start,
 * and the free tier allows 50,000 reads a day (architecture.md §3). So practice follows two
 * small queries instead of the whole library: cards in review that are due before a horizon,
 * and the next new cards. Cards that are not due yet are read a page at a time, when a
 * session gets to them.
 */

/** Stored `fsrs.state` values (domain/scheduler.ts): 0 new, 1 learning, 2 review, 3 relearning. */
const NEW_STATE = 0;
const STUDIED_STATES = [1, 2, 3];

/**
 * Cards that were practised before and are due before `horizon`, soonest first. New cards are
 * left out: they are due at once, so an unstudied backlog would be read again on every start.
 * The horizon is fixed when the listener starts, so practice starts a new one when the day
 * changes.
 */
export function dueCardsStream(store: UserStore, horizon: Date): Source<Card[]> {
  return queryStream(
    query(
      cardsRef(store),
      where('suspended', '==', false),
      where('fsrs.state', 'in', STUDIED_STATES),
      where('fsrs.dueAt', '<=', horizon),
      orderBy('fsrs.dueAt'),
    ),
    parseCard,
  );
}

/**
 * How many new cards practice follows: the first page of new cards, oldest first. At most 20
 * new cards are learned at once (the highest "New cards at once" setting), a session shows at
 * most one card per sibling group, and a Master word's two new cards are siblings, so 40
 * usually cover them, and 10 more leave room for cards whose sibling was shown before. A card
 * leaves the page once it is reviewed, and the next one takes its place. Big sibling groups
 * ("Learn this too") can still fill the page with cards a session cannot show, so then
 * practice reads further pages with {@link newCardsAfter}.
 */
export const NEW_CARDS_LIMIT = 2 * Math.max(...NEW_CARD_LIMITS) + 10;

/**
 * New cards that are not suspended, oldest first, optionally of one topic. Cards approved
 * together have the same creation time; the id orders them, so a page can start after any card.
 */
function newCards(topicId: string | undefined): QueryConstraint[] {
  const topic = topicId === undefined ? [] : [where('topicIds', 'array-contains', topicId)];
  return [
    where('suspended', '==', false),
    where('fsrs.state', '==', NEW_STATE),
    ...topic,
    orderBy('createdAt'),
    orderBy(documentId()),
  ];
}

/**
 * The first page of new cards in approval order, at most {@link NEW_CARDS_LIMIT}. With
 * `topicId`, only that topic's, so a topic session still finds its new cards behind a large
 * backlog.
 */
export function newCardsStream(store: UserStore, topicId?: string): Source<Card[]> {
  return queryStream(
    query(cardsRef(store), ...newCards(topicId), limit(NEW_CARDS_LIMIT)),
    parseCard,
  );
}

/** A page of cards, read once and not followed. */
export interface CardsPage {
  /** Its cards, in the order asked for. A damaged one is left out. */
  cards: Card[];
  /** Reads the page behind this one; undefined when this is the last. */
  next: (() => Promise<CardsPage>) | undefined;
}

/**
 * Reads at most `max` of `cards`, from the first one or from `start`. A damaged document counts
 * as read, so a page that lost cards to it still leads to the next one. From the server:
 * offline, the cache may hold only some of the cards, so the read fails instead of answering
 * with a partial page.
 */
async function readPage(
  cards: Query,
  max: number,
  start?: QueryStartAtConstraint,
): Promise<CardsPage> {
  const { docs } = await getDocsFromServer(query(cards, ...(start ? [start] : []), limit(max)));
  const last = docs.length < max ? undefined : docs.at(-1);
  return {
    cards: parseDocs(docs, parseCard),
    next: last && (() => readPage(cards, max, startAfter(last))),
  };
}

/**
 * The new cards after `after`, in the order and with the filters of {@link newCardsStream}.
 * Practice reads them when the first page is full and holds no card it can show.
 */
export function newCardsAfter(
  store: UserStore,
  after: Card,
  options: { topicId?: string | undefined; max?: number } = {},
): Promise<CardsPage> {
  const { topicId, max = NEW_CARDS_LIMIT } = options;
  const cards = query(cardsRef(store), ...newCards(topicId));
  return readPage(cards, max, startAfter(after.createdAt, after.id));
}

/**
 * How many cards that are not due yet practice reads at once, soonest due first. Within a
 * page, the cards closest to being forgotten come first.
 */
const AHEAD_PAGE = 100;

/**
 * Cards that are not due yet, soonest first; only a topic's own with `topicId`. Practice goes
 * on with them once no due or new card is left. Today asks for one card (`max: 1`) to know
 * whether there is anything to practise.
 */
export function cardsAhead(
  store: UserStore,
  now: Date,
  options: { topicId?: string | undefined; max?: number } = {},
): Promise<CardsPage> {
  const { topicId, max = AHEAD_PAGE } = options;
  const topic = topicId === undefined ? [] : [where('topicIds', 'array-contains', topicId)];
  return readPage(
    query(
      cardsRef(store),
      where('suspended', '==', false),
      ...topic,
      where('fsrs.dueAt', '>', now),
      orderBy('fsrs.dueAt'),
      // Cards can share a due time; the id orders them, so a page can start after any card.
      orderBy(documentId()),
    ),
    max,
  );
}

/**
 * How many items one card query may name: Firestore combines at most 30 values in an `in`
 * filter.
 */
export const ITEMS_PER_CARD_QUERY = 30;

/**
 * The cards of some items, followed live: the Library shows when each item is next due. At
 * most {@link ITEMS_PER_CARD_QUERY} items; the Library follows its rows in groups that size,
 * so one listener serves a page of rows.
 */
export function itemsCardsStream(store: UserStore, itemIds: readonly string[]): Source<Card[]> {
  if (itemIds.length === 0 || itemIds.length > ITEMS_PER_CARD_QUERY) {
    throw new RangeError(`Name 1 to ${ITEMS_PER_CARD_QUERY} items, not ${itemIds.length}.`);
  }
  return queryStream(query(cardsRef(store), where('itemId', 'in', [...itemIds])), parseCard);
}
