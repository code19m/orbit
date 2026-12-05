import { describe, expect, it } from 'vitest';
import { DEFAULT_SECONDS } from './estimate';
import type { Exercise, ItemKind, Template } from './model';
import type { Schedule } from './scheduler';
import {
  displayMinutes,
  interleave,
  planAhead,
  planSession,
  RELEARN_GAP,
  requeue,
  type SessionCard,
  type SessionOptions,
} from './session';

const now = new Date('2026-12-05T10:00:00Z');
const minutesAgo = (m: number) => new Date(now.getTime() - m * 60_000);

/** A card with a chance of recall `r`; new when `r` is undefined. */
function card(
  id: string,
  options: {
    r?: number;
    due?: Date;
    kind?: ItemKind;
    template?: Template;
    topics?: string[];
    sibling?: string;
    approved?: number;
    suspended?: boolean;
    stability?: number;
  } = {},
): SessionCard & { r: number } {
  const fresh = options.r === undefined;
  const schedule: Schedule = {
    dueAt: options.due ?? (fresh ? now : minutesAgo(1)),
    lastReviewAt: fresh ? null : minutesAgo(60 * 24),
    stability: options.stability ?? (fresh ? 0 : 3),
    stabilityFast: 0,
    difficulty: fresh ? 0 : 5,
    state: fresh ? 0 : 2,
    scheduleStatus: fresh ? 'new' : 'review',
    scheduledDays: 0,
    learningStep: 0,
    reps: fresh ? 0 : 2,
    lapses: 0,
  };
  return {
    id,
    kind: options.kind ?? 'vocab',
    template: options.template ?? 'recognize',
    siblingKey: options.sibling ?? id,
    topicIds: options.topics ?? [],
    suspended: options.suspended ?? false,
    schedule,
    approvedAt: minutesAgo(options.approved ?? 0),
    r: options.r ?? 0,
  };
}

function plan(cards: (SessionCard & { r: number })[], overrides: Partial<SessionOptions> = {}) {
  const recall = new Map(cards.map((c) => [c.schedule, c.r]));
  const options: SessionOptions = {
    now,
    minutes: 10,
    newCards: 10,
    retrievability: (schedule) => recall.get(schedule) as number,
    estimate: (exercise: Exercise) => DEFAULT_SECONDS[exercise],
    ...overrides,
  };
  return planSession(cards, options);
}

const ids = (result: { cards: SessionCard[] }) => result.cards.map((c) => c.id);

describe('planSession', () => {
  it('puts the cards closest to being forgotten first, then new cards', () => {
    const result = plan([
      card('new', { kind: 'grammar', template: 'apply' }),
      card('safe', { r: 0.9, kind: 'question', template: 'answer' }),
      card('urgent', { r: 0.5 }),
    ]);
    expect(ids(result)).toEqual(['urgent', 'safe', 'new']);
    expect(result.seconds).toBe(8 + 30 + 25 * 2);
  });

  it('breaks ties by due date, then by id in code-unit order on every device', () => {
    const result = plan(
      [
        card('b', { r: 0.7, due: minutesAgo(5) }),
        card('a', { r: 0.7, due: minutesAgo(5) }),
        card('C', { r: 0.7, due: minutesAgo(5) }),
        card('c', { r: 0.7, due: minutesAgo(50) }),
      ],
      { estimate: () => 1 },
    );
    // Same kind and no topics: interleaving cannot help, so the urgency order stays.
    // "C" sorts before "a" by code unit; a language-aware comparison would put it last.
    expect(ids(result)).toEqual(['c', 'C', 'a', 'b']);
  });

  it('leaves out cards that are not due, suspended, excluded or outside the topic', () => {
    const result = plan(
      [
        card('due', { r: 0.6, topics: ['llm'] }),
        card('due-now', { r: 0.7, due: now, topics: ['llm'] }),
        card('later', { r: 0.6, due: new Date(now.getTime() + 60_000), topics: ['llm'] }),
        card('suspended', { r: 0.6, suspended: true, topics: ['llm'] }),
        card('done', { r: 0.6, topics: ['llm'] }),
        card('other', { r: 0.6, topics: ['english'] }),
      ],
      { topicId: 'llm', exclude: new Set(['done']) },
    );
    expect(ids(result)).toEqual(['due', 'due-now']);
  });

  it('leaves out the siblings of cards already practised in this sitting', () => {
    const result = plan(
      [
        card('recognize', { r: 0.5, sibling: 'regard' }),
        card('recall', { r: 0.4, sibling: 'regard', template: 'recall' }),
        card('other', { r: 0.6 }),
      ],
      { exclude: new Set(['recognize']) },
    );
    expect(ids(result)).toEqual(['other']);
  });

  it('fills the session length with cards of different lengths', () => {
    const cards = [
      card('a', { r: 0.1, kind: 'question', template: 'answer' }),
      card('b', { r: 0.2, template: 'recall', stability: 40 }),
      card('c', { r: 0.3 }),
    ];
    // 5 min = 300 s: answer 30 s, then use-it 60 s, then recognize 8 s all fit.
    expect(ids(plan(cards, { minutes: 5 }))).toEqual(['a', 'b', 'c']);
  });

  it('stops at the first card that does not fit, so a short card never jumps ahead', () => {
    const slow = (id: string, r: number) => card(id, { r, kind: 'question', template: 'answer' });
    const estimate = (exercise: Exercise) => (exercise === 'answer' ? 200 : 8);
    // 300 s: "a" fits, "b" does not, and the short, less urgent "c" must not take its place.
    const result = plan([slow('a', 0.1), slow('b', 0.2), card('c', { r: 0.3 })], {
      minutes: 5,
      estimate,
    });
    expect(ids(result)).toEqual(['a']);
  });

  it('adds no new cards when a due card did not fit', () => {
    const estimate = (exercise: Exercise) => (exercise === 'answer' ? 250 : 8);
    const due = (id: string, r: number) => card(id, { r, kind: 'question', template: 'answer' });
    const result = plan([due('a', 0.1), due('b', 0.2), card('new')], { minutes: 5, estimate });
    expect(ids(result)).toEqual(['a']);
  });

  it('always includes the first card, even when it is longer than the session', () => {
    const result = plan([card('a', { r: 0.1 })], { minutes: 5, estimate: () => 999 });
    expect(ids(result)).toEqual(['a']);
  });

  it('lets new cards wait while due cards fill the session', () => {
    const due = Array.from({ length: 80 }, (_, i) => card(`due-${i}`, { r: i / 100 }));
    const result = plan([...due, card('new')], { minutes: 10 });
    expect(ids(result)).not.toContain('new');
    expect(result.seconds).toBeLessThanOrEqual(600);
  });

  it('adds new cards in approval order, up to the limit, at double time', () => {
    const result = plan(
      [
        card('third', { approved: 1 }),
        card('first', { approved: 30 }),
        card('second-b', { approved: 20 }),
        card('second-a', { approved: 20 }),
      ],
      { newCards: 3 },
    );
    expect(ids(result)).toEqual(['first', 'second-a', 'second-b']);
    expect(result.seconds).toBe(3 * 8 * 2);
    expect(ids(plan([card('new')], { newCards: 0 }))).toEqual([]);
  });

  it('shows at most one card of a sibling group', () => {
    const result = plan([
      card('recognize', { r: 0.5, sibling: 'regard' }),
      card('recall', { r: 0.4, sibling: 'regard', template: 'recall' }),
      card('regardless', { sibling: 'regard' }),
    ]);
    expect(ids(result)).toEqual(['recall']);
  });

  it('is empty when nothing is due and no new card is left', () => {
    expect(plan([card('later', { r: 0.9, due: new Date(now.getTime() + 1) })])).toEqual({
      cards: [],
      seconds: 0,
      end: 'cards',
    });
  });

  it('says what ended it, so a caller knows when more new cards could help', () => {
    const fresh = (count: number) =>
      Array.from({ length: count }, (_, i) => card(`new-${i}`, { approved: count - i }));
    // 5 min = 300 s, a new recognize card takes 16 s: 18 fit.
    expect(plan(fresh(30), { minutes: 5, newCards: 20 }).end).toBe('time');
    expect(plan([card('due', { r: 0.5 })], { minutes: 5, estimate: () => 200 }).end).toBe('cards');
    expect(
      plan([card('a', { r: 0.1 }), card('b', { r: 0.2 }), card('new')], {
        minutes: 5,
        estimate: () => 200,
      }).end,
    ).toBe('time');
    expect(plan(fresh(5), { newCards: 3 }).end).toBe('new-cards');
    expect(plan(fresh(3), { newCards: 3 }).end).toBe('new-cards');
    expect(plan(fresh(3), { newCards: 0 }).end).toBe('new-cards');
    // Siblings use up the candidates without reaching a limit.
    const siblings = [card('s1', { sibling: 'g' }), card('s2', { sibling: 'g' })];
    expect(plan(siblings).end).toBe('cards');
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
    expect(ids({ cards: interleave(cards) })).toEqual(['v1', 'q1', 'v2', 'v3']);
  });

  it('treats different topics of the same kind as different', () => {
    const cards = [
      card('a', { topics: ['english'] }),
      card('b', { topics: ['english'] }),
      card('c', { topics: ['idioms'] }),
    ];
    expect(ids({ cards: interleave(cards) })).toEqual(['a', 'c', 'b']);
  });

  it('looks only three places ahead, so a card never jumps far forward', () => {
    const cards = ['a', 'b', 'c', 'd'].map((id) => card(id));
    const late = card('q', { kind: 'question' });
    // After "a", the question is four places away and out of reach; after "b" it is in reach.
    expect(ids({ cards: interleave([...cards, late]) })).toEqual(['a', 'b', 'q', 'c', 'd']);
  });

  it('takes a card next once it was passed over twice, so it cannot drift to the end', () => {
    // "x" shares a topic with every card, so it is never the better neighbour.
    const alternating = Array.from({ length: 8 }, (_, i) =>
      card(`c${i}`, { topics: [i % 2 === 0 ? 't2' : 't1'] }),
    );
    const order = ids({
      cards: interleave([
        card('p', { topics: ['t1'] }),
        card('x', { topics: ['t1', 't2'] }),
        ...alternating,
      ]),
    });
    expect(order.indexOf('x')).toBeLessThanOrEqual(3);
  });
});

describe('planAhead', () => {
  it('reviews cards that are not due yet, lowest chance of recall first', () => {
    const soon = card('soon', { r: 0.93, due: new Date(now.getTime() + 60_000) });
    const later = card('later', { r: 0.99, due: new Date(now.getTime() + 600_000) });
    const recall = new Map([soon, later].map((c) => [c.schedule, c.r]));
    const result = planAhead([later, soon, card('new'), card('due', { r: 0.5 })], {
      now,
      minutes: 5,
      newCards: 10,
      retrievability: (schedule) => recall.get(schedule) as number,
      estimate: () => 10,
    });
    expect(ids(result)).toEqual(['soon', 'later']);
    expect(result.seconds).toBe(20);
    expect(result.end).toBe('cards');
    const short = planAhead([later, soon], {
      now,
      minutes: 0,
      newCards: 10,
      retrievability: (schedule) => recall.get(schedule) as number,
      estimate: () => 10,
    });
    expect(ids(short)).toEqual(['soon']);
    expect(short.end).toBe('time');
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

describe('displayMinutes', () => {
  it('rounds to whole minutes, at least one', () => {
    expect(displayMinutes(0)).toBe(1);
    expect(displayMinutes(89)).toBe(1);
    expect(displayMinutes(90)).toBe(2);
    expect(displayMinutes(600)).toBe(10);
  });
});
