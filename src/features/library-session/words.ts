import type { Card, Item } from '~/data/schemas';
import { DAY_MS, type ItemKind, type Template } from '~/domain/model';
import { isNew } from '~/domain/scheduler';

const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;

const count = (n: number, unit: string) => `${n} ${unit}${n === 1 ? '' : 's'}`;

const startOfDay = (date: Date) =>
  new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();

/**
 * How far ahead `at` is, in words: "in 20 minutes", "in 3 hours", "tomorrow", "in 5 days",
 * "in 2 months". Days count by the calendar, so "tomorrow" is the next date, whatever the hour.
 * `at` is after `now`.
 */
export function inWords(at: Date, now: Date): string {
  const ahead = at.getTime() - now.getTime();
  if (ahead < HOUR_MS) return `in ${count(Math.max(1, Math.round(ahead / MINUTE_MS)), 'minute')}`;
  if (ahead < DAY_MS) return `in ${count(Math.floor(ahead / HOUR_MS), 'hour')}`;
  // Rounded: a day with a clock change is 23 or 25 hours long.
  const days = Math.round((startOfDay(at) - startOfDay(now)) / DAY_MS);
  if (days === 1) return 'tomorrow';
  if (days < 30) return `in ${count(days, 'day')}`;
  const months = Math.round(days / 30.44);
  if (months < 12) return `in ${count(Math.max(1, months), 'month')}`;
  return `in ${count(Math.max(1, Math.round(days / 365.25)), 'year')}`;
}

/**
 * When an item is next due, for its Library row (screens.md §8): "Due in 5 days", "Due now",
 * or "New" while none of its cards has been practised. Null when no card is in practice (an
 * archived item, or cards not read yet).
 */
export function nextDue(cards: readonly Card[], now: Date): string | null {
  const practised = cards.filter((card) => !card.suspended);
  if (practised.length === 0) return null;
  const studied = practised.filter((card) => !isNew(card.fsrs));
  if (studied.length === 0) return 'New';
  const soonest = new Date(Math.min(...studied.map((card) => card.fsrs.dueAt.getTime())));
  return soonest <= now ? 'Due now' : `Due ${inWords(soonest, now)}`;
}

/** Each card as the learner knows it: what it asks of them. */
export const TEMPLATE_NAMES: Readonly<Record<Template, string>> = {
  recognize: 'Word to meaning',
  recall: 'Meaning to word',
  apply: 'Use the rule',
  answer: 'Answer the question',
};

/**
 * A card's state in words, for the item screen (screens.md §8): "Next review in 12 days",
 * "Learning", "New, not practised yet", or why it is paused.
 */
export function cardState(card: Card, archived: boolean, now: Date): string {
  if (card.suspended) {
    // An active item's card is paused only when its level no longer needs it: Recall at Recognize.
    return archived ? 'Paused while archived' : 'Paused at the Recognize level';
  }
  if (isNew(card.fsrs)) return 'New, not practised yet';
  if (card.fsrs.state !== 2) return 'Learning';
  const due = card.fsrs.dueAt;
  return due <= now ? 'Due now' : `Next review ${inWords(due, now)}`;
}

/** The kind once it is known: set at approval, or found by the AI's draft of a discarded item. */
export function kindOf(item: Item): ItemKind | null {
  return item.kind ?? item.draft.proposal?.kind ?? null;
}

/** The term, rule title or question; the captured text while there is no readable content. */
export function titleOf(item: Item): string {
  switch (item.kind) {
    case 'vocab':
      return item.content?.term ?? item.text;
    case 'grammar':
      return item.content?.title ?? item.text;
    case 'question':
      return item.content?.question ?? item.text;
    default:
      return item.text;
  }
}
