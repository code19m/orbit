import {
  documentId,
  getDocs,
  getDocsFromServer,
  limit,
  orderBy,
  type QueryConstraint,
  query,
  startAfter,
  where,
} from 'firebase/firestore';
import { NEW_CARD_LIMITS } from '~/domain/settings';
import { readDoc } from './convert';
import { queryStream, type Source } from './live';
import { type Card, parseCard } from './schemas';
import { cardsRef, type UserStore } from './store';

/**
 * Cards for practice. A listener reads every matching card when it starts, on each app start,
 * and the free tier allows 50,000 reads a day (architecture.md §3). So practice follows two
 * small queries instead of the whole library: cards in review that are due before a horizon,
 * and the next new cards.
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
 * How many new cards practice follows: the first page of new cards, oldest first. A session
 * takes at most 20 new cards (the highest "New cards per session" setting) and at most one
 * card per sibling group, and a Master word's two new cards are siblings, so 40 usually cover
 * a full session, and 10 more leave room for cards whose sibling was practised earlier in the
 * sitting. Big sibling groups ("Learn this too") can still fill the page with few groups, so
 * when the page is full and the session plan is short, practice reads further pages with
 * {@link newCardsAfter}. A card leaves the page once it is reviewed.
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

/**
 * The next new cards after `after`, in the order and with the filters of
 * {@link newCardsStream}. Read once, not followed: practice calls it when the first page is
 * full and does not fill the session.
 */
export async function newCardsAfter(
  store: UserStore,
  after: Card,
  options: { topicId?: string | undefined; limit: number },
): Promise<Card[]> {
  const snapshot = await getDocs(
    query(
      cardsRef(store),
      ...newCards(options.topicId),
      startAfter(after.createdAt, after.id),
      limit(options.limit),
    ),
  );
  return snapshot.docs.flatMap((doc) => readDoc(doc, parseCard) ?? []);
}

/** How many not-yet-due cards "Practise ahead" considers, soonest due first. */
export const AHEAD_LIMIT = 200;

/**
 * Cards that are not due yet, soonest first, for "Practise ahead"; only a topic's own with
 * `topicId`. Read once, not followed. Today asks for one card (`max: 1`) to know whether to
 * offer it. A session reads `fromServer`: offline, the cache may hold only some of the cards,
 * so the read fails instead of answering with a partial list.
 */
export async function cardsAhead(
  store: UserStore,
  now: Date,
  options: { topicId?: string | undefined; max?: number; fromServer?: boolean } = {},
): Promise<Card[]> {
  const { topicId, max = AHEAD_LIMIT, fromServer = false } = options;
  const topic = topicId === undefined ? [] : [where('topicIds', 'array-contains', topicId)];
  const read = fromServer ? getDocsFromServer : getDocs;
  const snapshot = await read(
    query(
      cardsRef(store),
      where('suspended', '==', false),
      ...topic,
      where('fsrs.dueAt', '>', now),
      orderBy('fsrs.dueAt'),
      limit(max),
    ),
  );
  return snapshot.docs.flatMap((doc) => readDoc(doc, parseCard) ?? []);
}

/** An item's cards, for its detail page. */
export function itemCardsStream(store: UserStore, itemId: string): Source<Card[]> {
  return queryStream(query(cardsRef(store), where('itemId', '==', itemId)), parseCard);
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
