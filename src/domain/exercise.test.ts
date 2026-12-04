import { describe, expect, it } from 'vitest';
import { exerciseFor, fallbackExercise, rotate } from './exercise';

describe('exerciseFor', () => {
  it.each([
    ['recognize', 100, 'recognize'],
    ['apply', 0, 'apply'],
    ['answer', 45, 'answer'],
    ['recall', 0, 'recall'],
    ['recall', 6.9, 'recall'],
    ['recall', 7, 'fill-gap'],
    ['recall', 29.9, 'fill-gap'],
    ['recall', 30, 'use-it'],
  ] as const)('%s with stability %d days is %s', (template, stability, exercise) => {
    expect(exerciseFor(template, stability)).toBe(exercise);
  });
});

describe('fallbackExercise', () => {
  it('replaces the sentence check with fill the gap and keeps the others', () => {
    expect(fallbackExercise('use-it')).toBe('fill-gap');
    expect(fallbackExercise('recall')).toBe('recall');
  });
});

describe('rotate', () => {
  it('shows a different option each review and wraps around', () => {
    const examples = ['a', 'b', 'c'];
    expect([0, 1, 2, 3, 4].map((rotation) => rotate(examples, rotation))).toEqual([
      'a',
      'b',
      'c',
      'a',
      'b',
    ]);
  });

  it('copes with damaged rotation values and empty lists', () => {
    expect(rotate(['a', 'b'], -1)).toBe('b');
    expect(rotate(['a', 'b'], 2.7)).toBe('a');
    expect(rotate(['a', 'b'], Number.NaN)).toBe('a');
    expect(rotate(['a', 'b'], Number.POSITIVE_INFINITY)).toBe('a');
    expect(rotate([], 3)).toBeUndefined();
  });
});
