import { beforeAll, describe, expect, it } from 'vitest';
import { createSchedulers } from '~/domain/scheduler';
import type { SessionCard } from '~/domain/session';
import { card, minutes, NOW } from '~/test/cards';
import { buildPlan, mixLabel, type PlanInput, sizeLabel } from './plan';

const schedulers = createSchedulers();
beforeAll(() => schedulers.ready());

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

describe('buildPlan', () => {
  const input = (cards: PlanInput['cards'], change: Partial<PlanInput> = {}): PlanInput => ({
    cards,
    topicId: undefined,
    now: NOW,
    session: { minutes: 10, newCards: 5 },
    estimate: () => 30,
    schedulers,
    ...change,
  });

  it('counts reviews apart from new cards, with at most the new cards the learner chose', () => {
    const fresh = Array.from({ length: 6 }, (_, n) => card(`n${n}`, { fresh: true }));
    const plan = buildPlan(input([card('a'), card('b'), ...fresh]));
    expect([plan.reviews, plan.fresh]).toEqual([2, 5]);
  });

  it('practises ahead only cards that are not due yet, in the chosen topic', () => {
    const cards = [
      card('due'),
      card('soon', { due: minutes(60), topicIds: ['t1'] }),
      card('other', { due: minutes(60), topicIds: ['t2'] }),
      card('new', { fresh: true, topicIds: ['t1'] }),
    ];
    const plan = buildPlan(input(cards, { topicId: 't1' }), 'ahead');
    expect(plan.cards.map((entry) => entry.id)).toEqual(['soon']);
    expect([plan.reviews, plan.fresh]).toEqual([1, 0]);
  });
});
