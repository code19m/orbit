import type { Card, Item, KindContent } from '~/data/schemas';
import { exerciseFor } from '~/domain/exercise';
import { type Exercise, type ItemKind, type Level, Rating, type Template } from '~/domain/model';
import type { Schedule } from '~/domain/scheduler';

/**
 * One showing of a card in a session: the card, its item's content and level, and the exercise
 * for its memory strength (learning-model.md §8). The level picks the memory target the grade
 * uses (§4). A card graded Forgot comes back as a new turn.
 */
export type Turn = KindContent & { card: Card; level: Level; exercise: Exercise };

/** The kind of item each card template practises (architecture.md §3, Card). */
const KIND_OF: Readonly<Record<Template, ItemKind>> = {
  recognize: 'vocab',
  recall: 'vocab',
  apply: 'grammar',
  answer: 'question',
};

/**
 * The turn for a card, or null when its item cannot be practised: it is gone, no longer
 * active (archived on another device), its content or level cannot be read, or it is of
 * another kind.
 */
export function turnFor(card: Card, item: Item | undefined): Turn | null {
  if (
    item?.status !== 'active' ||
    item.content === null ||
    item.level === null ||
    item.kind !== KIND_OF[card.template]
  ) {
    return null;
  }
  const { level } = item;
  const exercise = exerciseFor(card.template, card.fsrs.stability);
  switch (item.kind) {
    case 'vocab':
      return { kind: item.kind, content: item.content, card, level, exercise };
    case 'grammar':
      return { kind: item.kind, content: item.content, card, level, exercise };
    case 'question':
      return { kind: item.kind, content: item.content, card, level, exercise };
  }
}

/**
 * The turn for a card graded Forgot, when it comes back: its new schedule, the next example
 * (the stored rotation moved on with the review), and the exercise for its new strength.
 */
export function again(turn: Turn, schedule: Schedule): Turn {
  const card = { ...turn.card, fsrs: schedule, rotation: turn.card.rotation + 1 };
  return { ...turn, card, exercise: exerciseFor(card.template, schedule.stability) };
}

/** What the learner calls the card: the word, the rule or the question. */
export function titleOf(turn: KindContent): string {
  switch (turn.kind) {
    case 'vocab':
      return turn.content.term;
    case 'grammar':
      return turn.content.title;
    case 'question':
      return turn.content.question;
  }
}

/**
 * Where the session is, for the route line. The cards that were due when it started have an
 * end ("Card 3 of 12"); after the last of them, practice goes on without one ("Card 13").
 * `dueAhead` counts the cards left up to that last one, with the card on the screen.
 */
export function positionLabel(done: number, dueAhead: number): string {
  return dueAhead > 0 ? `Card ${positionText(done, dueAhead)}` : positionText(done, dueAhead);
}

/** The same beside the route line, where there is little room: "3 of 12", then "Card 13". */
export function positionText(done: number, dueAhead: number): string {
  return dueAhead > 0 ? `${done + 1} of ${done + dueAhead}` : `Card ${done + 1}`;
}

/** One stored grade. */
export interface Graded {
  cardId: string;
  title: string;
  rating: Rating;
}

export interface Outcome {
  /** Cards graded at least once. */
  cards: number;
  /** Cards graded Remembered the first time they were shown. */
  remembered: number;
  /** Titles of the cards graded Forgot the first time, in the order they were shown. */
  forgot: string[];
}

/**
 * The numbers for the summary (screens.md §7). A card that came back after Forgot counts
 * once, by its first grade, so the cards remembered and forgotten add up to the cards.
 */
export function outcomeOf(grades: readonly Graded[]): Outcome {
  const first = new Map<string, Graded>();
  for (const grade of grades) if (!first.has(grade.cardId)) first.set(grade.cardId, grade);
  const cards = [...first.values()];
  return {
    cards: cards.length,
    remembered: cards.filter((card) => card.rating === Rating.Remembered).length,
    forgot: cards.filter((card) => card.rating === Rating.Forgot).map((card) => card.title),
  };
}
