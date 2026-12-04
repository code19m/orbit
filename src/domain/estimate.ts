import type { Exercise } from './model';

/**
 * How long a card takes, used to fill a session by time (learning-model.md §7).
 * The estimate is the median of the learner's last reviews of that exercise; before there
 * is enough history, a default is used.
 */

export const DEFAULT_SECONDS: Readonly<Record<Exercise, number>> = {
  recognize: 8,
  recall: 12,
  'fill-gap': 20,
  'use-it': 60,
  apply: 25,
  answer: 30,
};

/** Reviews of one exercise needed before its median replaces the default. */
export const MIN_HISTORY = 10;
/** Only the most recent reviews count, so the estimate follows the learner's pace. */
export const HISTORY_SIZE = 200;

export interface TimedReview {
  exercise: Exercise;
  elapsedMs: number;
}

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = sorted.length >> 1;
  return sorted.length % 2 === 1
    ? (sorted[middle] as number)
    : ((sorted[middle - 1] as number) + (sorted[middle] as number)) / 2;
}

/**
 * Returns the estimate in seconds per exercise.
 * `reviews` must be ordered newest first, as the review log query returns them.
 */
export function createEstimator(reviews: readonly TimedReview[]): (exercise: Exercise) => number {
  const recent = new Map<Exercise, number[]>();
  for (const review of reviews) {
    const times = recent.get(review.exercise) ?? [];
    if (times.length < HISTORY_SIZE) times.push(review.elapsedMs / 1000);
    recent.set(review.exercise, times);
  }
  const estimates = new Map<Exercise, number>();
  for (const [exercise, times] of recent) {
    if (times.length >= MIN_HISTORY) estimates.set(exercise, median(times));
  }
  return (exercise) => estimates.get(exercise) ?? DEFAULT_SECONDS[exercise];
}
