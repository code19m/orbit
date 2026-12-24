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
