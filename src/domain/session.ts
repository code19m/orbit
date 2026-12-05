import { exerciseFor } from './exercise';
import type { Exercise, ItemKind, Template } from './model';
import { isNew, type Schedule } from './scheduler';

/**
 * Builds a practice session (learning-model.md §7). Deterministic: the same cards, time and
 * settings always give the same session.
 */

export interface SessionCard {
  id: string;
  kind: ItemKind;
  template: Template;
  /** Cards with the same key are siblings; a session shows at most one of them. */
  siblingKey: string;
  topicIds: readonly string[];
  suspended: boolean;
  schedule: Schedule;
  /** When the item was approved; new cards come in this order. */
  approvedAt: Date;
}

export interface SessionOptions {
  now: Date;
  /** Only cards with this topic; undefined means all topics. */
  topicId?: string | undefined;
  minutes: number;
  /** The most new cards in one session. */
  newCards: number;
  /** Cards already practised in this sitting, left out by "Practise more" with their siblings. */
  exclude?: ReadonlySet<string> | undefined;
  retrievability: (schedule: Schedule, now: Date) => number;
  /** Seconds one card of this exercise takes. */
  estimate: (exercise: Exercise) => number;
}

/**
 * Why a plan has no more cards: the next card did not fit the session length (`time`), the
 * new cards reached their limit (`new-cards`), or every candidate was used (`cards`). Only
 * `cards` means that more candidates, such as another page of new cards, could add more.
 */
export type PlanEnd = 'time' | 'new-cards' | 'cards';

export interface SessionPlan {
  cards: SessionCard[];
  /** Estimated length in seconds. */
  seconds: number;
  end: PlanEnd;
}

/** Neighbouring cards are reordered within this many places, so urgency stays close. */
const INTERLEAVE_WINDOW = 3;
/** A card passed over this many times while interleaving is taken next. */
const MAX_PASSES = 2;

/** A forgotten card comes back after at least this many other cards. */
export const RELEARN_GAP = 3;

function inFilter(card: SessionCard, options: SessionOptions): boolean {
  return (
    !card.suspended &&
    !options.exclude?.has(card.id) &&
    (options.topicId === undefined || card.topicIds.includes(options.topicId))
  );
}

/** Orders ids by code unit, so the order is the same whatever the device's language. */
function byId(a: SessionCard, b: SessionCard): number {
  return Number(a.id > b.id) - Number(a.id < b.id);
}

/** Most urgent first: lowest chance of recall, then earliest due, then id for stability. */
function byUrgency(cards: SessionCard[], options: SessionOptions): SessionCard[] {
  const recall = new Map(
    cards.map((card) => [card.id, options.retrievability(card.schedule, options.now)]),
  );
  return cards.sort(
    (a, b) =>
      (recall.get(a.id) as number) - (recall.get(b.id) as number) ||
      a.schedule.dueAt.getTime() - b.schedule.dueAt.getTime() ||
      byId(a, b),
  );
}

function secondsFor(card: SessionCard, options: SessionOptions): number {
  const seconds = options.estimate(exerciseFor(card.template, card.schedule.stability));
  // A new card goes through learning steps, so it takes about twice as long.
  return isNew(card.schedule) ? seconds * 2 : seconds;
}

interface Fill {
  cards: SessionCard[];
  seconds: number;
  siblings: Set<string>;
  options: SessionOptions;
}

/**
 * An empty plan. Sibling groups of cards already practised in this sitting count as taken,
 * so "Practise more" does not show the other direction of a word just practised.
 */
function emptyFill(cards: readonly SessionCard[], options: SessionOptions): Fill {
  const exclude = options.exclude;
  const practised = exclude ? cards.filter((card) => exclude.has(card.id)) : [];
  return {
    cards: [],
    seconds: 0,
    siblings: new Set(practised.map((card) => card.siblingKey)),
    options,
  };
}

/**
 * Adds cards in order while they fit the time budget, at most `max` of them. Stops at the
 * first card that does not fit, so a less urgent short card never replaces a more urgent long
 * one. The first card is always added, so a session is never empty while cards are available.
 * Returns why it stopped.
 */
function fill(plan: Fill, candidates: SessionCard[], budget: number, max: number): PlanEnd {
  let added = 0;
  for (const card of candidates) {
    if (added >= max) return 'new-cards';
    if (plan.siblings.has(card.siblingKey)) continue;
    const seconds = secondsFor(card, plan.options);
    if (plan.cards.length > 0 && plan.seconds + seconds > budget) return 'time';
    plan.cards.push(card);
    plan.seconds += seconds;
    plan.siblings.add(card.siblingKey);
    added++;
  }
  return added >= max ? 'new-cards' : 'cards';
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
 * {@link MAX_PASSES} times is taken next, so no card drifts far from its place.
 */
export function interleave<T extends SessionCard>(cards: readonly T[]): T[] {
  const rest = [...cards];
  const passes = new Map<T, number>();
  const ordered: T[] = [];
  while (rest.length > 0) {
    const previous = ordered.at(-1);
    const head = rest[0] as T;
    const found =
      previous && (passes.get(head) ?? 0) < MAX_PASSES
        ? rest.slice(0, INTERLEAVE_WINDOW).findIndex((card) => !similar(previous, card))
        : 0;
    const index = Math.max(found, 0);
    for (const passed of rest.slice(0, index)) passes.set(passed, (passes.get(passed) ?? 0) + 1);
    ordered.push(rest.splice(index, 1)[0] as T);
  }
  return ordered;
}

/**
 * The session for one tap on Start: due cards first, most urgent first, then new cards in
 * approval order, all within the session length. Empty when nothing is due and no new card
 * is available; then offer {@link planAhead}.
 */
export function planSession(cards: readonly SessionCard[], options: SessionOptions): SessionPlan {
  const budget = options.minutes * 60;
  const eligible = cards.filter((card) => inFilter(card, options));
  const due = byUrgency(
    eligible.filter((card) => !isNew(card.schedule) && card.schedule.dueAt <= options.now),
    options,
  );
  const fresh = eligible
    .filter((card) => isNew(card.schedule))
    .sort((a, b) => a.approvedAt.getTime() - b.approvedAt.getTime() || byId(a, b));

  const state = emptyFill(cards, options);
  // New cards wait while a due card did not fit, so reviews never pile up (§7.5).
  const dueEnd = fill(state, due, budget, Number.POSITIVE_INFINITY);
  const end = dueEnd === 'time' ? dueEnd : fill(state, fresh, budget, options.newCards);
  return { cards: interleave(state.cards), seconds: state.seconds, end };
}

/**
 * "Practise ahead": when nothing is due, reviews cards that are not due yet, those closest
 * to being forgotten first. Early reviews are recorded normally.
 */
export function planAhead(cards: readonly SessionCard[], options: SessionOptions): SessionPlan {
  const ahead = byUrgency(
    cards.filter(
      (card) =>
        inFilter(card, options) && !isNew(card.schedule) && card.schedule.dueAt > options.now,
    ),
    options,
  );
  const state = emptyFill(cards, options);
  const end = fill(state, ahead, options.minutes * 60, Number.POSITIVE_INFINITY);
  return { cards: interleave(state.cards), seconds: state.seconds, end };
}

/** Puts a card graded Forgot back into the queue after at least {@link RELEARN_GAP} others. */
export function requeue<T>(remaining: readonly T[], card: T): T[] {
  const at = Math.min(RELEARN_GAP, remaining.length);
  return [...remaining.slice(0, at), card, ...remaining.slice(at)];
}

/** Session length for display, in whole minutes and at least 1. */
export function displayMinutes(seconds: number): number {
  return Math.max(1, Math.round(seconds / 60));
}
