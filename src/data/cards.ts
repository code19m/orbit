import { getDocs, limit, orderBy, query, where } from 'firebase/firestore';
import { readDoc } from './convert';
import { queryStream, type Source } from './live';
import { type Card, parseCard } from './schemas';
import { cardsRef, type UserStore } from './store';

/**
 * Cards for practice. Listening to every card would cost one read per card on each app start,
 * which the free tier cannot afford for a large library, so the listener covers only cards
 * due before `horizon`. New cards are due at once, so they are included.
 */
export function dueCardsStream(store: UserStore, horizon: Date): Source<Card[]> {
  return queryStream(
    query(
      cardsRef(store),
      where('suspended', '==', false),
      where('fsrs.dueAt', '<=', horizon),
      orderBy('fsrs.dueAt'),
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
