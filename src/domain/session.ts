import type { ItemKind } from './model';
import { isNew, type Schedule } from './scheduler';

/**
 * Decides which cards come next in practice (learning-model.md §7). Practice has no length: it
 * goes on until the learner stops, or until every card was shown. Deterministic: the same
 * cards, time and settings always give the same order.
 */

export interface SessionCard {
  id: string;
  kind: ItemKind;
  /** Cards with the same key are siblings; a session shows at most one of them. */
  siblingKey: string;
  topicIds: readonly string[];
  suspended: boolean;
  schedule: Schedule;
  /** When the item was approved; new cards come in this order. */
  approvedAt: Date;
}

/**
 * Why a card comes now, in the order practice takes them:
 *
 * - `due`: its review time has come, or its next learning step.
 * - `new`: never practised, and fewer new cards than the limit are being learned.
 * - `ahead`: not due yet; the cards closest to being forgotten first.
 * - `more-new`: a new card over the limit, once no other card is left.
 * - `early`: it waits for its next learning step, and nothing else is left.
 */
export type Reason = 'due' | 'new' | 'ahead' | 'more-new' | 'early';

export interface Choice<T extends SessionCard = SessionCard> {
  card: T;
  reason: Reason;
}

export interface OrderOptions {
  now: Date;
  /** Only cards with this topic; undefined means all topics. */
  topicId?: string | undefined;
  /**
   * How many new cards may be in their first learning steps at once while other cards are left
   * to practise. 0 leaves new cards out.
   */
  newCards: number;
  /** The card this session has shown, or will show, of each sibling group (by its key). */
  shown?: ReadonlyMap<string, string> | undefined;
  /** Cards on the screen or waiting in the session's queue; they are not chosen again. */
  waiting?: ReadonlySet<string> | undefined;
  retrievability: (schedule: Schedule, now: Date) => number;
}

/** Neighbouring cards are reordered within this many places, so urgency stays close. */
const INTERLEAVE_WINDOW = 3;
/** A card passed over this many times while interleaving is taken next. */
const MAX_PASSES = 2;

/** A forgotten card comes back after at least this many other cards. */
export const RELEARN_GAP = 3;

/** Stored `state` values (scheduler.ts): 1 learning, 3 relearning. */
const LEARNING = 1;
const RELEARNING = 3;

/** True while a card is in its short learning steps, first or after it was forgotten. */
function inSteps(schedule: Schedule): boolean {
  return schedule.state === LEARNING || schedule.state === RELEARNING;
}

/** Orders ids by code unit, so the order is the same whatever the device's language. */
function byId(a: SessionCard, b: SessionCard): number {
  return Number(a.id > b.id) - Number(a.id < b.id);
}

const byDue = (a: SessionCard, b: SessionCard) =>
  a.schedule.dueAt.getTime() - b.schedule.dueAt.getTime() || byId(a, b);

const byApproval = (a: SessionCard, b: SessionCard) =>
  a.approvedAt.getTime() - b.approvedAt.getTime() || byId(a, b);

/** Most urgent first: lowest chance of recall, then earliest due, then id for stability. */
function byUrgency<T extends SessionCard>(cards: readonly T[], options: OrderOptions): T[] {
  const recall = new Map(
    cards.map((card) => [card.id, options.retrievability(card.schedule, options.now)]),
  );
  return [...cards].sort(
    (a, b) => (recall.get(a.id) as number) - (recall.get(b.id) as number) || byDue(a, b),
  );
}

/**
 * Every card practice can still show now, in the order it takes them (see {@link Reason}), at
 * most one of each sibling group. A card comes once in a session, except that a card in its
 * learning steps comes back when its next step is due.
 *
 * New cards are paced, not limited: while as many as `newCards` are being learned, the next
 * ones wait behind every other card, so new words do not push each other out.
 */
export function practiceOrder<T extends SessionCard>(
  cards: readonly T[],
  options: OrderOptions,
): Choice<T>[] {
  const { now, topicId, newCards } = options;
  const isDue = (card: SessionCard) => card.schedule.dueAt <= now;
  const isWaiting = (card: SessionCard) => options.waiting?.has(card.id) === true;

  const matching = cards.filter(
    (card) => !card.suspended && (topicId === undefined || card.topicIds.includes(topicId)),
  );
  const open = matching.filter((card) => {
    if (isWaiting(card)) return false;
    const shown = options.shown?.get(card.siblingKey);
    return shown === undefined || (shown === card.id && inSteps(card.schedule) && isDue(card));
  });
  const studied = open.filter((card) => !isNew(card.schedule));
  const later = studied.filter((card) => !isDue(card));
  const fresh = open.filter((card) => isNew(card.schedule)).sort(byApproval);
  const beingLearned = matching.filter(
    (card) => card.schedule.state === LEARNING || (isNew(card.schedule) && isWaiting(card)),
  ).length;

  const order: Choice<T>[] = [];
  const groups = new Set<string>();
  const take = (reason: Reason, from: readonly T[], most = Number.POSITIVE_INFINITY) => {
    let left = most;
    for (const card of from) {
      if (left <= 0) return;
      if (groups.has(card.siblingKey)) continue;
      groups.add(card.siblingKey);
      order.push({ card, reason });
      left -= 1;
    }
  };
  take('due', byUrgency(studied.filter(isDue), options));
  take('new', fresh, newCards - beingLearned);
  take(
    'ahead',
    byUrgency(
      later.filter((card) => !inSteps(card.schedule)),
      options,
    ),
  );
  if (newCards > 0) take('more-new', fresh);
  take('early', later.filter((card) => inSteps(card.schedule)).sort(byDue));
  return order;
}

function similar(a: SessionCard, b: SessionCard): boolean {
  const sameTopic =
    a.topicIds.length === 0 && b.topicIds.length === 0
      ? true
      : a.topicIds.some((topic) => b.topicIds.includes(topic));
  return a.kind === b.kind && sameTopic;
}

/**
 * Reorders cards so that neighbours differ in kind or topic where possible (interleaving),
 * looking only a few places ahead so the urgency order is kept. A card that was passed over
 * {@link MAX_PASSES} times is taken next, so no card drifts far from its place. `previous` is
 * the card right before these, when they join a queue.
 */
export function interleave<T extends SessionCard>(cards: readonly T[], previous?: T): T[] {
  const rest = [...cards];
  const passes = new Map<T, number>();
  const ordered: T[] = [];
  while (rest.length > 0) {
    const before = ordered.at(-1) ?? previous;
    const head = rest[0] as T;
    const found =
      before && (passes.get(head) ?? 0) < MAX_PASSES
        ? rest.slice(0, INTERLEAVE_WINDOW).findIndex((card) => !similar(before, card))
        : 0;
    const index = Math.max(found, 0);
    for (const passed of rest.slice(0, index)) passes.set(passed, (passes.get(passed) ?? 0) + 1);
    ordered.push(rest.splice(index, 1)[0] as T);
  }
  return ordered;
}

/** Puts a card graded Forgot back into the queue after at least {@link RELEARN_GAP} others. */
export function requeue<T>(remaining: readonly T[], card: T): T[] {
  const at = Math.min(RELEARN_GAP, remaining.length);
  return [...remaining.slice(0, at), card, ...remaining.slice(at)];
}
