import { describe, expect, it } from 'vitest';
import type { SessionCard } from '~/domain/session';
import { mixLabel, sizeLabel } from './plan';

const cards = (count: number) => Array.from({ length: count }, () => ({}) as SessionCard);

describe('session labels', () => {
  it('give the size in cards and whole minutes (learning-model.md §7)', () => {
    expect(sizeLabel({ cards: cards(16), seconds: 590 })).toBe('16 cards · about 10 min');
    expect(sizeLabel({ cards: cards(1), seconds: 8 })).toBe('1 card · about 1 min');
  });

  it('split reviews from new cards and leave out a part that is zero', () => {
    const plan = (reviews: number, fresh: number) => ({
      cards: cards(reviews + fresh),
      seconds: 60,
      reviews,
      fresh,
    });

    expect(mixLabel(plan(12, 4))).toBe('12 to review, 4 new');
    expect(mixLabel(plan(3, 0))).toBe('3 to review');
    expect(mixLabel(plan(0, 5))).toBe('5 new');
  });
});
