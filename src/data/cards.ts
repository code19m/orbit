import { getDocs, limit, orderBy, query, where } from 'firebase/firestore';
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
 * How many new cards practice follows, oldest first. A session takes at most 20 new cards
 * (the highest "New cards per session" setting) and at most one card per sibling group, and a
 * Master word's two new cards are siblings, so 40 cover a full session; 10 more leave room
 * for cards whose sibling was practised earlier in the sitting. A card leaves this list once
 * it is reviewed, so "Practise more" sees the next ones.
 */
export const NEW_CARDS_LIMIT = 2 * Math.max(...NEW_CARD_LIMITS) + 10;

/**
 * The next new cards in approval order, at most {@link NEW_CARDS_LIMIT}. With `topicId`, only
 * that topic's, so a topic session still finds its new cards behind a large backlog.
 */
export function newCardsStream(store: UserStore, topicId?: string): Source<Card[]> {
  const topic = topicId === undefined ? [] : [where('topicIds', 'array-contains', topicId)];
  return queryStream(
    query(
      cardsRef(store),
      where('suspended', '==', false),
      where('fsrs.state', '==', NEW_STATE),
      ...topic,
      orderBy('createdAt'),
      limit(NEW_CARDS_LIMIT),
    ),
    parseCard,
  );
}

/** How many not-yet-due cards "Practise ahead" considers, soonest due first. */
export const AHEAD_LIMIT = 200;

/** Cards that are not due yet, for "Practise ahead". Read once, not followed. */
export async function cardsAhead(store: UserStore, now: Date): Promise<Card[]> {
  const snapshot = await getDocs(
    query(
      cardsRef(store),
      where('suspended', '==', false),
      where('fsrs.dueAt', '>', now),
      orderBy('fsrs.dueAt'),
      limit(AHEAD_LIMIT),
    ),
  );
  return snapshot.docs.flatMap((doc) => readDoc(doc, parseCard) ?? []);
}

/** An item's cards, for its detail page. */
export function itemCardsStream(store: UserStore, itemId: string): Source<Card[]> {
  return queryStream(query(cardsRef(store), where('itemId', '==', itemId)), parseCard);
}
