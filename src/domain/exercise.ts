import type { Exercise, Template } from './model';

/**
 * Exercises grow with memory strength (learning-model.md §8).
 * Only the vocab recall card changes: recall, then fill the gap, then use it in a sentence.
 */

/** Stability (days) from which a recall card is practised as fill the gap. */
export const FILL_GAP_FROM_DAYS = 7;
/** Stability (days) from which a recall card is practised as use it in a sentence. */
export const USE_IT_FROM_DAYS = 30;

export function exerciseFor(template: Template, stabilityDays: number): Exercise {
  if (template !== 'recall') return template;
  if (stabilityDays >= USE_IT_FROM_DAYS) return 'use-it';
  if (stabilityDays >= FILL_GAP_FROM_DAYS) return 'fill-gap';
  return 'recall';
}

/** Used when the sentence check cannot run (for example the AI is unavailable). */
export function fallbackExercise(exercise: Exercise): Exercise {
  return exercise === 'use-it' ? 'fill-gap' : exercise;
}

/**
 * Picks the example or prompt for this review. A card shows a different one each time
 * (encoding variability); `rotation` is stored on the card and increases after each review.
 */
export function rotate<T>(options: readonly T[], rotation: number): T | undefined {
  // A damaged rotation (NaN, Infinity) starts again from the first option.
  const turn = Number.isFinite(rotation) ? Math.trunc(rotation) : 0;
  const index = ((turn % options.length) + options.length) % options.length;
  return options[index];
}
