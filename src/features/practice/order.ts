import { type Card, toSessionCard } from '~/data/schemas';
import type { Schedulers } from '~/domain/scheduler';
import { type Choice, type OrderOptions, practiceOrder, type SessionCard } from '~/domain/session';

/** A card as practice orders it, with the stored card it stands for. */
export interface Entry extends SessionCard {
  stored: Card;
}

export function toEntry(card: Card): Entry {
  return { ...toSessionCard(card), stored: card };
}

export interface OrderInput extends Omit<OrderOptions, 'retrievability'> {
  cards: readonly Card[];
  schedulers: Schedulers;
}

/** The cards practice can still show, in the order it takes them (learning-model.md §7). */
export function orderCards({ cards, schedulers, ...options }: OrderInput): Choice<Entry>[] {
  return practiceOrder(cards.map(toEntry), {
    ...options,
    retrievability: schedulers.retrievability,
  });
}

/** How many cards {@link comingItems} looks ahead, now and later. */
const COMING = 20;

/**
 * The items of the cards that come first, now and when the next cards are due. This device
 * reads them ahead, so the next session opens with a card at once, today or tomorrow, and goes
 * on for a while without a connection.
 */
export function comingItems(
  order: readonly Choice<Entry>[],
  due: readonly Card[],
  now: Date,
): string[] {
  const first = order.slice(0, COMING).map((choice) => choice.card.stored);
  const later = due.filter((card) => card.fsrs.dueAt > now).slice(0, COMING);
  return [...new Set([...first, ...later].map((card) => card.itemId))];
}

export interface Waiting {
  /** Cards whose review time has come, or their next learning step. */
  due: number;
  /** Cards never practised. */
  fresh: number;
}

/** What Today shows: how many cards wait, one of each sibling group, as in a session. */
export function countWaiting(order: readonly Choice[]): Waiting {
  const count = (...reasons: Choice['reason'][]) =>
    order.filter((choice) => reasons.includes(choice.reason)).length;
  return { due: count('due'), fresh: count('new', 'more-new') };
}
