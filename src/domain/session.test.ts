import { describe, expect, it } from 'vitest';
import type { ItemKind } from './model';
import type { Schedule } from './scheduler';
import {
  type Choice,
  interleave,
  type OrderOptions,
  practiceOrder,
  RELEARN_GAP,
  requeue,
  type SessionCard,
} from './session';

const now = new Date('2026-12-05T10:00:00Z');
const minutes = (m: number) => new Date(now.getTime() + m * 60_000);

interface TestCard extends SessionCard {
  /** The chance of recall the options answer for this card. */
  r: number;
}

/**
 * A card with a chance of recall `r`, due a minute ago unless `due` says when; new when `r` is
 * undefined. `step` puts it in its first learning steps, `relearn` in the steps after Forgot.
 */
function card(
  id: string,
  options: {
    r?: number;
    due?: Date;
    kind?: ItemKind;
    topics?: string[];
    sibling?: string;
    approved?: number;
    suspended?: boolean;
    state?: 'review' | 'step' | 'relearn';
  } = {},
): TestCard {
  const fresh = options.r === undefined;
  const state = { review: 2, step: 1, relearn: 3 } as const;
  const schedule: Schedule = {
    dueAt: options.due ?? (fresh ? now : minutes(-1)),
    lastReviewAt: fresh ? null : minutes(-60 * 24),
    stability: fresh ? 0 : 3,
    stabilityFast: 0,
    difficulty: fresh ? 0 : 5,
    state: fresh ? 0 : state[options.state ?? 'review'],
    scheduleStatus: fresh ? 'new' : 'review',
    scheduledDays: 0,
    learningStep: 0,
    reps: fresh ? 0 : 2,
    lapses: 0,
  };
  return {
    id,
    kind: options.kind ?? 'vocab',
    siblingKey: options.sibling ?? id,
    topicIds: options.topics ?? [],
    suspended: options.suspended ?? false,
    schedule,
    approvedAt: minutes(-(options.approved ?? 0)),
    r: options.r ?? 0,
  };
}

function order(cards: TestCard[], options: Partial<OrderOptions> = {}): Choice<TestCard>[] {
  const recall = new Map(cards.map((c) => [c.schedule, c.r]));
  return practiceOrder(cards, {
    now,
    newCards: 10,
    retrievability: (schedule) => recall.get(schedule) as number,
    ...options,
  });
}

const ids = (choices: Choice<TestCard>[]) => choices.map((choice) => choice.card.id);
const reasons = (choices: Choice<TestCard>[]) =>
  Object.fromEntries(choices.map((choice) => [choice.card.id, choice.reason]));
const names = (cards: SessionCard[]) => cards.map((c) => c.id);

describe('practiceOrder', () => {
  it('takes due cards, then new ones, then cards that are not due yet', () => {
    const result = order([
      card('new'),
      card('soon', { r: 0.93, due: minutes(60) }),
      card('safe', { r: 0.9 }),
      card('later', { r: 0.99, due: minutes(600) }),
      card('urgent', { r: 0.5 }),
      card('step', { r: 0.98, due: minutes(8), state: 'step' }),
    ]);

    expect(ids(result)).toEqual(['urgent', 'safe', 'new', 'soon', 'later', 'step']);
    expect(reasons(result)).toEqual({
      urgent: 'due',
      safe: 'due',
      new: 'new',
      soon: 'ahead',
      later: 'ahead',
      step: 'early',
    });
  });

  it('goes on when nothing is due and no card is new, so practice is always there', () => {
    const result = order([
      card('safe', { r: 0.99, due: minutes(60) }),
      card('fading', { r: 0.94, due: minutes(600) }),
    ]);
    // The chance of recall decides, not the due date.
    expect(ids(result)).toEqual(['fading', 'safe']);
    expect(order([])).toEqual([]);
  });

  it('breaks ties by due date, then by id in code-unit order on every device', () => {
    const result = order([
      card('b', { r: 0.7, due: minutes(-5) }),
      card('a', { r: 0.7, due: minutes(-5) }),
      card('C', { r: 0.7, due: minutes(-5) }),
      card('c', { r: 0.7, due: minutes(-50) }),
    ]);
    // "C" sorts before "a" by code unit; a language-aware comparison would put it last.
    expect(ids(result)).toEqual(['c', 'C', 'a', 'b']);
  });

  it('leaves out cards that are suspended, waiting in the queue or outside the topic', () => {
    const result = order(
      [
        card('due', { r: 0.6, topics: ['llm'] }),
        card('due-now', { r: 0.7, due: now, topics: ['llm'] }),
        card('suspended', { r: 0.6, suspended: true, topics: ['llm'] }),
        card('queued', { r: 0.6, topics: ['llm'] }),
        card('other', { r: 0.6, topics: ['english'] }),
      ],
      { topicId: 'llm', waiting: new Set(['queued']) },
    );
    expect(ids(result)).toEqual(['due', 'due-now']);
  });

  it('takes new cards in approval order', () => {
    const result = order([
      card('third', { approved: 1 }),
      card('first', { approved: 30 }),
      card('second-b', { approved: 20 }),
      card('second-a', { approved: 20 }),
    ]);
    expect(ids(result)).toEqual(['first', 'second-a', 'second-b', 'third']);
  });

  describe('siblings', () => {
    const recognize = card('recognize', { r: 0.5, sibling: 'regard' });
    const recall = card('recall', { r: 0.4, sibling: 'regard' });

    it('show at most one card of a group', () => {
      expect(ids(order([recognize, recall, card('regardless', { sibling: 'regard' })]))).toEqual([
        'recall',
      ]);
    });

    it('wait for another session once one of them was shown', () => {
      const shown = new Map([['regard', 'recognize']]);
      expect(ids(order([recall, card('other', { r: 0.6 })], { shown }))).toEqual(['other']);
    });
  });

  describe('a card this session has shown', () => {
    const shown = new Map([['card', 'card']]);

    it('does not come again, however long the session goes on', () => {
      expect(order([card('card', { r: 0.99, due: minutes(600) })], { shown })).toEqual([]);
      // Its grade was stored, but the list still has the card as it was.
      expect(order([card('card', { r: 0.5 })], { shown })).toEqual([]);
    });

    it('comes back when its next learning step is due, and not before', () => {
      for (const state of ['step', 'relearn'] as const) {
        expect(order([card('card', { r: 0.98, due: minutes(3), state })], { shown })).toEqual([]);
        const back = order([card('card', { r: 0.97, due: now, state })], { shown });
        expect(reasons(back)).toEqual({ card: 'due' });
      }
    });
  });

  describe('new cards', () => {
    const fresh = (count: number) =>
      Array.from({ length: count }, (_, i) => card(`new-${i}`, { approved: count - i }));
    const ahead = card('ahead', { r: 0.95, due: minutes(600) });

    it('come up to the limit, and the rest once no other card is left', () => {
      const result = order([...fresh(4), ahead], { newCards: 3 });
      expect(ids(result)).toEqual(['new-0', 'new-1', 'new-2', 'ahead', 'new-3']);
      expect(reasons(result)['new-3']).toBe('more-new');
    });

    it('wait while as many as the limit are being learned', () => {
      const learning = card('learning', { r: 0.98, due: minutes(8), state: 'step' });
      const queued = card('queued');
      const relearning = card('relearning', { r: 0.9, due: minutes(5), state: 'relearn' });
      const cards = [...fresh(2), learning, queued, relearning, ahead];
      const waiting = new Set(['queued']);
      // Being learned: the card in its first steps, and the new card in the queue. A card
      // forgotten later is not new.
      expect(ids(order(cards, { newCards: 2, waiting }))).toEqual([
        'ahead',
        'new-0',
        'new-1',
        'relearning',
        'learning',
      ]);
      expect(ids(order(cards, { newCards: 3, waiting }))).toEqual([
        'new-0',
        'ahead',
        'new-1',
        'relearning',
        'learning',
      ]);
    });

    it('count as being learned only inside the chosen topic', () => {
      const cards = [
        card('new', { topics: ['llm'] }),
        card('elsewhere', { r: 0.98, due: minutes(8), state: 'step', topics: ['english'] }),
        card('ahead', { r: 0.95, due: minutes(600), topics: ['llm'] }),
      ];
      expect(ids(order(cards, { newCards: 1, topicId: 'llm' }))).toEqual(['new', 'ahead']);
    });

    it('never come when they are turned off', () => {
      expect(ids(order([...fresh(2), ahead], { newCards: 0 }))).toEqual(['ahead']);
    });
  });
});

describe('interleave', () => {
  it('separates similar neighbours by looking a few places ahead', () => {
    const cards = [
      card('v1', { topics: ['english'] }),
      card('v2', { topics: ['english'] }),
      card('q1', { kind: 'question', topics: ['llm'] }),
      card('v3', { topics: ['english'] }),
    ];
    expect(names(interleave(cards))).toEqual(['v1', 'q1', 'v2', 'v3']);
  });

  it('starts from the card before them in the queue', () => {
    const cards = [card('v2'), card('q1', { kind: 'question' })];
    expect(names(interleave(cards, card('v1')))).toEqual(['q1', 'v2']);
    expect(names(interleave(cards))).toEqual(['v2', 'q1']);
  });

  it('treats different topics of the same kind as different', () => {
    const cards = [
      card('a', { topics: ['english'] }),
      card('b', { topics: ['english'] }),
      card('c', { topics: ['idioms'] }),
    ];
    expect(names(interleave(cards))).toEqual(['a', 'c', 'b']);
  });

  it('looks only three places ahead, so a card never jumps far forward', () => {
    const cards = ['a', 'b', 'c', 'd'].map((id) => card(id));
    const late = card('q', { kind: 'question' });
    // After "a", the question is four places away and out of reach; after "b" it is in reach.
    expect(names(interleave([...cards, late]))).toEqual(['a', 'b', 'q', 'c', 'd']);
  });

  it('takes a card next once it was passed over twice, so it cannot drift to the end', () => {
    // "x" shares a topic with every card, so it is never the better neighbour.
    const alternating = Array.from({ length: 8 }, (_, i) =>
      card(`c${i}`, { topics: [i % 2 === 0 ? 't2' : 't1'] }),
    );
    const mixed = names(
      interleave([
        card('p', { topics: ['t1'] }),
        card('x', { topics: ['t1', 't2'] }),
        ...alternating,
      ]),
    );
    expect(mixed.indexOf('x')).toBeLessThanOrEqual(3);
  });
});

describe('requeue', () => {
  it(`brings a forgotten card back after ${RELEARN_GAP} other cards`, () => {
    expect(requeue(['b', 'c', 'd', 'e'], 'a')).toEqual(['b', 'c', 'd', 'a', 'e']);
  });

  it('puts it last when fewer cards are left', () => {
    expect(requeue(['b'], 'a')).toEqual(['b', 'a']);
    expect(requeue([], 'a')).toEqual(['a']);
  });
});
