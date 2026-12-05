import { type Card, toSessionCard } from '~/data/schemas';
import type { Exercise } from '~/domain/model';
import { isNew, type Schedulers } from '~/domain/scheduler';
import { displayMinutes, planAhead, planSession, type SessionPlan } from '~/domain/session';
import type { Settings } from '~/domain/settings';

export interface PlanInput {
  /** Due and new cards (or, for `ahead`, cards not due yet). */
  cards: readonly Card[];
  topicId: string | undefined;
  now: Date;
  session: Settings['session'];
  estimate: (exercise: Exercise) => number;
  schedulers: Schedulers;
  /** Cards practised earlier in this sitting ("Practise more"). */
  exclude?: ReadonlySet<string> | undefined;
}

export interface Plan extends SessionPlan {
  /** Cards practised before. */
  reviews: number;
  /** Cards never practised. */
  fresh: number;
}

/**
 * The session one tap on Start begins (learning-model.md §7), or "Practise ahead" when
 * nothing is due. Today shows its size; Practice runs it.
 */
export function buildPlan(input: PlanInput, mode: 'due' | 'ahead' = 'due'): Plan {
  const options = {
    now: input.now,
    topicId: input.topicId,
    minutes: input.session.minutes,
    newCards: input.session.newCards,
    exclude: input.exclude,
    retrievability: input.schedulers.retrievability,
    estimate: input.estimate,
  };
  const cards = input.cards.map(toSessionCard);
  const plan = mode === 'due' ? planSession(cards, options) : planAhead(cards, options);
  const fresh = plan.cards.filter((card) => isNew(card.schedule)).length;
  return { ...plan, reviews: plan.cards.length - fresh, fresh };
}

/** "16 cards · about 10 min". */
export function sizeLabel(plan: Pick<SessionPlan, 'cards' | 'seconds'>): string {
  const count = plan.cards.length;
  return `${count} ${count === 1 ? 'card' : 'cards'} · about ${displayMinutes(plan.seconds)} min`;
}

/** "12 to review, 4 new"; a part that is zero is left out. */
export function mixLabel(plan: Pick<Plan, 'reviews' | 'fresh'>): string {
  const parts = [
    plan.reviews > 0 ? `${plan.reviews} to review` : '',
    plan.fresh > 0 ? `${plan.fresh} new` : '',
  ].filter(Boolean);
  return parts.join(', ');
}
