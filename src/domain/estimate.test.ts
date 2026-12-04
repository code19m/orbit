import { describe, expect, it } from 'vitest';
import { createEstimator, DEFAULT_SECONDS, HISTORY_SIZE, MIN_HISTORY } from './estimate';
import type { Exercise } from './model';

const reviews = (exercise: Exercise, seconds: number[]) =>
  seconds.map((s) => ({ exercise, elapsedMs: s * 1000 }));

describe('createEstimator', () => {
  it('uses the documented defaults without history', () => {
    const estimate = createEstimator([]);
    expect(DEFAULT_SECONDS).toEqual({
      recognize: 8,
      recall: 12,
      'fill-gap': 20,
      'use-it': 60,
      apply: 25,
      answer: 30,
    });
    expect(estimate('answer')).toBe(30);
  });

  it('keeps the default until there is enough history', () => {
    const estimate = createEstimator(reviews('recall', Array(MIN_HISTORY - 1).fill(4)));
    expect(estimate('recall')).toBe(DEFAULT_SECONDS.recall);
  });

  it('uses the median, so one long pause does not matter', () => {
    const odd = createEstimator(reviews('recognize', [3, 3, 4, 4, 5, 5, 6, 6, 7, 7, 900]));
    expect(odd('recognize')).toBe(5);
    const even = createEstimator(reviews('apply', [10, 10, 10, 10, 10, 20, 20, 20, 20, 20]));
    expect(even('apply')).toBe(15);
  });

  it('counts only the most recent reviews', () => {
    const recent = reviews('answer', Array(HISTORY_SIZE).fill(10));
    const old = reviews('answer', Array(HISTORY_SIZE).fill(90));
    expect(createEstimator([...recent, ...old])('answer')).toBe(10);
  });
});
