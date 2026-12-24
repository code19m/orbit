import { createRouter, memoryHistory } from '@solidjs/router';
import { screen, waitFor } from '@testing-library/dom';
import userEvent from '@testing-library/user-event';
import { createMemo, createSignal, flush, Loading } from 'solid-js';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AiClient } from '~/ai/client';
import { type CardsPage, cardsAhead, newCardsAfter, newCardsStream } from '~/data/cards';
import { readItems } from '~/data/items';
import {
  CardUnavailableError,
  newReviewId,
  ReviewedElsewhereError,
  recordReview,
} from '~/data/reviews';
import type { Card, Item, KindContent } from '~/data/schemas';
import type { UserStore } from '~/data/store';
import type { SentenceCheck } from '~/domain/content';
import { type ItemKind, Rating, type Template } from '~/domain/model';
import { createSchedulers } from '~/domain/scheduler';
import { DEFAULT_SETTINGS, type Settings } from '~/domain/settings';
import { AppContext, type AppServices } from '~/features/context';
import { card, minutes, NOW } from '~/test/cards';
import { GRAMMAR, QUESTION, VOCAB } from '~/test/content';
import { item } from '~/test/items';
import { renderTest } from '~/test/render';
import { clearToasts, ToastRegion } from '~/ui';
import { Practice } from './Practice';

vi.mock('~/data/cards', () => ({
  cardsAhead: vi.fn(),
  newCardsAfter: vi.fn(),
  newCardsStream: vi.fn(),
  // A small page, so a test can fill it.
  NEW_CARDS_LIMIT: 2,
}));
// features/ cannot make a Firestore error, so an error with Firestore's code stands in for one.
// src/data/errors.test.ts tests the real check.
vi.mock('~/data/errors', () => ({
  isUnavailable: (error: unknown) => (error as { code?: unknown }).code === 'unavailable',
}));
vi.mock('~/data/items', () => ({ readItems: vi.fn() }));
vi.mock('~/data/reviews', async (original) => ({
  ...(await original<typeof import('~/data/reviews')>()),
  recordReview: vi.fn(),
  newReviewId: vi.fn(),
}));

const schedulers = createSchedulers();
beforeAll(() => schedulers.ready());

const STORE = {} as UserStore;
const MEANING = 'Very careful about every small detail.';
const NOT_STARTED = 'Could not start the session.';
const DONE = { name: 'Session done' };
const RECOGNIZE = 'What does it mean in this sentence?';
/** Firestore could not reach its server: offline, or not reconnected yet. */
const unavailable = Object.assign(new Error('Failed to get documents from server.'), {
  code: 'unavailable',
});
/** A failure that is not the connection's, such as a bug. */
const bug = () => new TypeError("Cannot read properties of undefined (reading 'fsrs')");

interface CardChange {
  template?: Template;
  stability?: number;
  due?: Date;
  /** Never practised. */
  fresh?: boolean;
  /** Practised once and in its first learning steps. */
  learning?: boolean;
  topicIds?: string[];
  siblingKey?: string;
}

const KIND_OF: Record<Template, ItemKind> = {
  recognize: 'vocab',
  recall: 'vocab',
  apply: 'grammar',
  answer: 'question',
};

/** A card of item `id`; review cards of the same strength come in the order of `due`. */
function practiceCard(id: string, change: CardChange = {}): Card {
  const base = card(id, {
    ...(change.due && { due: change.due }),
    ...(change.fresh && { fresh: change.fresh }),
    ...(change.topicIds && { topicIds: change.topicIds }),
  });
  const template = change.template ?? 'recognize';
  return {
    ...base,
    template,
    kind: KIND_OF[template],
    siblingKey: change.siblingKey ?? id,
    fsrs: {
      ...base.fsrs,
      stability: change.stability ?? base.fsrs.stability,
      ...(change.learning && { state: 1 as const, scheduleStatus: 'learning' as const }),
    },
  };
}

/** A page of cards, and how the page behind it is read when there is one. */
const pageOf = (cards: Card[], next?: CardsPage['next']): CardsPage => ({ cards, next });

/** A word whose example sentences do not use it, so it shows only once. */
const word = (term: string): KindContent => ({ kind: 'vocab', content: { ...VOCAB, term } });
const meticulous: KindContent = { kind: 'vocab', content: VOCAB };

interface Start {
  due?: Card[];
  fresh?: Card[];
  items?: Item[];
  path?: string;
  settings?: Settings;
  /** The session waits for this, as it waits for the scheduler to load. */
  loading?: Promise<void>;
  online?: boolean;
}

function setup(start: Start = {}) {
  const [dueCards, setDue] = createSignal(start.due ?? []);
  const [newDay, setNewDay] = createSignal<Promise<Card[]>>();
  const [fresh, setFresh] = createSignal(start.fresh ?? []);
  const [online, setOnline] = createSignal(start.online ?? true);
  // The device's time moves with `wait`.
  let time = NOW.getTime();
  const items = new Map((start.items ?? []).map((entry) => [entry.id, entry]));
  vi.mocked(readItems).mockImplementation(async (_store, ids) =>
    ids.flatMap((id) => items.get(id) ?? []),
  );
  // As in the app, a graded card leaves the list of new cards, and the due list has it only
  // while its next review or learning step is today.
  vi.mocked(recordReview).mockImplementation(async (_store, review, scheduler, now) => {
    const { schedule } = scheduler.review(review.card.fsrs, review.card.id, review.rating, now);
    const stored = { ...review.card, fsrs: schedule, rotation: review.card.rotation + 1 };
    const others = (cards: Card[]) => cards.filter((entry) => entry.id !== stored.id);
    setFresh(others);
    setDue((cards) => [...others(cards), ...(schedule.dueAt <= minutes(12 * 60) ? [stored] : [])]);
    return { rating: review.rating, schedule };
  });
  const checkSentence = vi.fn<AiClient['checkSentence']>();
  const settings = vi.fn(() => start.settings ?? DEFAULT_SETTINGS);
  const history = memoryHistory(start.path ?? '/practice');
  const Router = createRouter({
    history,
    routes: [
      { path: '/', component: () => <p>Today screen</p> },
      { path: '/practice', component: Practice },
    ],
  });
  const { unmount } = renderTest(() => {
    const loaded = createMemo(async () => {
      await start.loading;
      return schedulers;
    });
    const due = createMemo(() => newDay() ?? dueCards());
    const app: AppServices = {
      account: () => ({ uid: 'u1', name: 'Kim', email: null, photoUrl: null }),
      store: STORE,
      now: () => new Date(time),
      clock: () => NOW,
      online,
      prefs: { voices: () => ({ us: undefined, uk: undefined }), setVoice: () => {} },
      ai: { checkSentence } as unknown as AiClient,
      settings,
      showTheme: () => {},
      topics: () => [],
      inbox: () => [],
      practice: { due, fresh, schedulers: loaded },
      signOut: async () => {},
    };
    return (
      <AppContext value={app}>
        <Router>{(route) => <Loading>{route.children}</Loading>}</Router>
        <ToastRegion />
      </AppContext>
    );
  });
  return {
    history,
    setOnline,
    checkSentence,
    settings,
    unmount,
    /** Midnight passes: the due cards of the new day are read. */
    startDay: (cards: Promise<Card[]>) => setNewDay(cards),
    /** Moves the device's time on. */
    wait: (ms: number) => {
      time += ms;
    },
  };
}

/** Text on screen, not its copy in the screen reader's live region. */
const SHOWN = { ignore: '.visually-hidden, script, style' };
const findShown = (text: string) => screen.findByText(text, SHOWN);
const shown = (text: string) => screen.queryByText(text, SHOWN);

/** The summary's numbers by their labels, such as `{ Cards: '2', Time: '<1 min' }`. */
const numbers = () => {
  const summary = screen.queryByRole('heading', DONE)?.closest('section');
  const stats = Array.from(summary?.querySelectorAll('dl > div') ?? []);
  return Object.fromEntries(
    stats.map((stat) => [
      stat.querySelector('dt')?.textContent,
      stat.querySelector('dd')?.textContent,
    ]),
  );
};
/** What the summary counts: `[cards, remembered]`. */
const counted = () => {
  const { Card, Cards = Card, Remembered } = numbers();
  return [Number(Cards), Number(Remembered)];
};

/** What the screen's hidden live regions say. */
const announced = () =>
  Array.from(document.querySelectorAll('.visually-hidden[role="status"]'))
    .map((region) => region.textContent ?? '')
    .filter((text) => text !== '');

/** Presses a key; false when the screen took it (prevented its default). */
const press = (
  key: string,
  target: EventTarget = document.activeElement ?? document.body,
  init: KeyboardEventInit = {},
) =>
  target.dispatchEvent(
    new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...init }),
  );

const button = (name: string) => screen.getByRole('button', { name });
const route = (label: string) => screen.findByRole('img', { name: label });

/** Waits until the card with this instruction is on screen and has focus, in its field if any. */
async function cardReady(instruction: string) {
  const heading = await screen.findByRole('heading', { name: instruction });
  const field = heading.closest('article')?.querySelector('input, textarea');
  await vi.waitFor(() => expect(document.activeElement).toBe(field ?? heading));
}

/** Answers the recognize card for `term` with the keyboard: Space, then 1 or 2. */
async function recognize(term: string, key: '1' | '2') {
  await findShown(term);
  await cardReady(RECOGNIZE);
  press(' ');
  await findShown(MEANING);
  press(key);
}

const grades = () =>
  vi.mocked(recordReview).mock.calls.map(([, review]) => [review.card.id, review.rating]);
/** The ids of the items each read asked for. */
const itemReads = () => vi.mocked(readItems).mock.calls.map(([, ids]) => ids);
const reviewIds = () => vi.mocked(recordReview).mock.calls.map(([, review]) => review.reviewId);

function deferred<T>() {
  let settle: (value: T) => void = () => {};
  let fail: (error: unknown) => void = () => {};
  const promise = new Promise<T>((resolve, reject) => {
    settle = resolve;
    fail = reject;
  });
  return { promise, settle, fail };
}

beforeEach(() => {
  vi.resetAllMocks();
  let reviews = 0;
  vi.mocked(newReviewId).mockImplementation(() => `r${++reviews}`);
  vi.mocked(cardsAhead).mockResolvedValue(pageOf([]));
  vi.mocked(newCardsAfter).mockResolvedValue(pageOf([]));
  vi.mocked(newCardsStream).mockReturnValue((next) => {
    next([]);
    return () => {};
  });
});

afterEach(() => {
  clearToasts();
  vi.useRealTimers();
});

describe('Practice: a session', () => {
  it('runs the session one card at a time, stores each grade, and ends with the summary', async () => {
    const a = practiceCard('a', { due: minutes(-50) });
    const b = practiceCard('b', { due: minutes(-40) });
    const { history } = setup({
      due: [a, b],
      items: [item('a', word('candid')), item('b', word('diligent'))],
    });

    expect(await route('Card 1 of 2')).toBeTruthy();
    expect(await findShown('candid')).toBeTruthy();
    // The meaning is the answer: hidden until asked for.
    expect(shown(MEANING)).toBeNull();
    await cardReady(RECOGNIZE);
    press(' ');
    expect(await findShown(MEANING)).toBeTruthy();
    expect(shown('sinchkov')).toBeTruthy();
    expect(announced()).toContain(`Answer: ${MEANING}`);
    press('2');

    expect(await route('Card 2 of 2')).toBeTruthy();
    expect(await findShown('diligent')).toBeTruthy();
    await userEvent.click(button('Show answer'));
    await userEvent.click(await screen.findByRole('button', { name: 'Remembered' }));

    expect(await screen.findByRole('heading', DONE)).toBeTruthy();
    expect(counted()).toEqual([2, 2]);
    expect(Object.keys(numbers())).toEqual(['Cards', 'Remembered', 'Time']);
    expect(numbers()).toMatchObject({ Time: '<1 min' });
    expect(screen.queryByRole('region', { name: 'Forgot' })).toBeNull();

    const reviews = vi.mocked(recordReview).mock.calls;
    expect(reviews[0]).toEqual([
      STORE,
      {
        reviewId: 'r1',
        card: a,
        rating: Rating.Remembered,
        exercise: 'recognize',
        elapsedMs: 0,
        sessionId: expect.any(String),
        device: 'desktop',
      },
      expect.anything(),
      NOW,
    ]);
    expect(reviews[1]?.[1].sessionId).toBe(reviews[0]?.[1].sessionId);

    await userEvent.click(screen.getByRole('link', { name: 'Done' }));
    expect(history.get()).toBe('/');
  });

  it('brings a card graded Forgot back after three others, and lists it in the summary', async () => {
    const terms = ['candid', 'diligent', 'frugal', 'lucid', 'prudent'];
    const ids = ['a', 'b', 'c', 'd', 'e'];
    setup({
      due: ids.map((id, index) => practiceCard(id, { due: minutes(-50 + index * 10) })),
      items: ids.map((id, index) => item(id, word(terms[index] as string))),
    });

    await recognize('candid', '1');
    expect(await route('Card 2 of 6')).toBeTruthy();
    for (const term of ['diligent', 'frugal', 'lucid', 'candid', 'prudent']) {
      await recognize(term, '2');
    }

    expect(await screen.findByRole('heading', DONE)).toBeTruthy();
    expect(grades()).toEqual([
      ['a', Rating.Forgot],
      ['b', Rating.Remembered],
      ['c', Rating.Remembered],
      ['d', Rating.Remembered],
      ['a', Rating.Remembered],
      ['e', Rating.Remembered],
    ]);
    // Each showing is its own review, also when the card comes back. The card comes back with
    // the schedule its first grade stored, so its next save builds on that one.
    expect(new Set(reviewIds()).size).toBe(6);
    const first = await vi.mocked(recordReview).mock.results[0]?.value;
    expect(vi.mocked(recordReview).mock.calls[4]?.[1].card.fsrs).toEqual(first.schedule);
    // A card counts once, by its first grade.
    expect(counted()).toEqual([5, 4]);
    const forgot = screen.getByRole('region', { name: 'Forgot' });
    expect(forgot.querySelectorAll('li')).toHaveLength(1);
    expect(forgot.textContent).toContain('candid');
  });

  it('brings a forgotten card back with its next example and the exercise for its new strength', async () => {
    const examples = ['A meticulous plan works.', 'She is meticulous with money.'];
    setup({
      due: [
        practiceCard('a', { due: minutes(-50) }),
        practiceCard('b', { template: 'recall', stability: 10, due: minutes(-40) }),
      ],
      items: [item('a', { kind: 'vocab', content: { ...VOCAB, examples } }), item('b', meticulous)],
    });
    const example = () => document.querySelector('mark')?.parentElement?.textContent;

    await cardReady(RECOGNIZE);
    expect(example()).toBe(examples[0]);
    press(' ');
    await findShown(MEANING);
    press('1');
    await cardReady('Fill the gap');
    await userEvent.type(screen.getByRole('textbox', { name: 'Your answer' }), 'careful{Enter}');
    await userEvent.click(await screen.findByRole('button', { name: 'Continue' }));

    expect(await route('Card 3')).toBeTruthy();
    await cardReady(RECOGNIZE);
    expect(example()).toBe(examples[1]);
    press(' ');
    await findShown(MEANING);
    press('2');
    // Forgotten, the memory is weak again: recall comes before filling the gap.
    expect(await route('Card 4')).toBeTruthy();
    await cardReady('Which word or phrase has this meaning?');
  });

  it('goes on past the due cards, with new ones and then the cards closest to being forgotten', async () => {
    const ahead = [
      practiceCard('fresh-in-mind', { due: minutes(60 * 24), stability: 90 }),
      practiceCard('fading', { due: minutes(60 * 48), stability: 2 }),
    ];
    vi.mocked(cardsAhead).mockResolvedValue(pageOf(ahead));
    setup({
      due: [practiceCard('due')],
      fresh: [practiceCard('new', { fresh: true })],
      items: ['due', 'new', 'fading', 'fresh-in-mind'].map((id) => item(id, word(id))),
    });

    expect(await route('Card 1 of 1')).toBeTruthy();
    await recognize('due', '2');
    // No end any more: the line grows by one stop for each card.
    expect(await route('Card 2')).toBeTruthy();
    await recognize('new', '2');
    expect(await route('Card 3')).toBeTruthy();
    await recognize('fading', '2');
    await recognize('fresh-in-mind', '2');

    // Every card was shown once.
    expect(await screen.findByRole('heading', DONE)).toBeTruthy();
    expect(counted()).toEqual([4, 4]);
    expect(grades().map(([id]) => id)).toEqual(['due', 'new', 'fading', 'fresh-in-mind']);
  });

  it('starts with cards that are not due yet when nothing else waits', async () => {
    vi.mocked(cardsAhead).mockResolvedValue(pageOf([practiceCard('x', { due: minutes(60) })]));
    setup({ items: [item('x', word('candid'))] });

    expect(await findShown('candid')).toBeTruthy();
    expect(await route('Card 1')).toBeTruthy();
    expect(cardsAhead).toHaveBeenCalledExactlyOnceWith(STORE, NOW, { topicId: undefined });
  });

  it('brings a new card back when its next learning step is due', async () => {
    vi.mocked(cardsAhead).mockResolvedValue(
      pageOf([practiceCard('x', { due: minutes(60) }), practiceCard('y', { due: minutes(90) })]),
    );
    const { wait } = setup({
      fresh: [practiceCard('n', { fresh: true })],
      items: [item('n', word('candid')), item('x', word('diligent')), item('y', word('frugal'))],
    });

    await recognize('candid', '2');
    await findShown('diligent');
    // The first step after Remembered is 10 minutes.
    wait(10 * 60_000);
    await recognize('diligent', '2');
    await recognize('frugal', '2');
    await recognize('candid', '2');

    expect(await screen.findByRole('heading', DONE)).toBeTruthy();
    expect(grades().map(([id]) => id)).toEqual(['n', 'x', 'y', 'n']);
    // It builds on the schedule its first grade stored, and counts once.
    const first = await vi.mocked(recordReview).mock.results[0]?.value;
    expect(vi.mocked(recordReview).mock.calls[3]?.[1].card.fsrs).toEqual(first.schedule);
    expect(counted()).toEqual([3, 3]);
    expect(numbers()).toMatchObject({ Time: '10 min' });
  });
});

describe('Practice: memory targets', () => {
  it('grades with the target the item’s level has now, not the one the card last used', async () => {
    // Every card was last reviewed at 85%; the learner has changed the targets since.
    const settings = { ...DEFAULT_SETTINGS, retention: { recognize: 0.8, master: 0.95 } };
    const { settings: read } = setup({
      due: ['a', 'b', 'c'].map((id, index) => practiceCard(id, { due: minutes(-50 + index) })),
      items: [
        item('a', word('candid'), { level: 'master' }),
        item('b', word('diligent'), { level: 'recognize' }),
        item('c', word('frugal'), { level: 'master' }),
      ],
      settings,
    });

    await recognize('candid', '2');
    await recognize('diligent', '2');
    // A target changed during the session counts from the next grade.
    read.mockReturnValue({ ...settings, retention: { recognize: 0.8, master: 0.9 } });
    await recognize('frugal', '2');

    expect(await screen.findByRole('heading', DONE)).toBeTruthy();
    const targets = vi
      .mocked(recordReview)
      .mock.calls.map(([, review, scheduler]) => [review.card.id, scheduler.retention]);
    expect(targets).toEqual([
      ['a', 0.95],
      ['b', 0.8],
      ['c', 0.9],
    ]);
  });
});

describe('Practice: keys', () => {
  it('leaves Space on a button to the button, and a held key to its first press', async () => {
    setup({ due: [practiceCard('a')], items: [item('a', word('candid'))] });
    await findShown('candid');
    await cardReady(RECOGNIZE);

    const stop = button('Stop');
    stop.focus();
    expect(press(' ', stop)).toBe(true);
    flush();
    expect(shown(MEANING)).toBeNull();

    press(' ', document.body);
    await findShown(MEANING);
    // Holding 2 after a grade must not grade the next card too.
    expect(press('2', document.body, { repeat: true })).toBe(true);
    flush();
    expect(recordReview).not.toHaveBeenCalled();
  });
});

describe('Practice: exercises', () => {
  it('recognize marks the word in its example sentence', async () => {
    setup({ due: [practiceCard('a')], items: [item('a', meticulous)] });

    await cardReady(RECOGNIZE);
    const mark = document.querySelector('mark');
    expect(mark?.textContent).toBe('meticulous');
    expect(mark?.parentElement?.textContent).toBe(VOCAB.examples[0]);
  });

  it('recall shows the meaning and the first translation; the answer shows the word', async () => {
    setup({
      due: [practiceCard('a', { template: 'recall' })],
      items: [item('a', meticulous)],
    });

    await cardReady('Which word or phrase has this meaning?');
    expect(shown(MEANING)).toBeTruthy();
    // The learner's first translation language comes first (Settings: Uzbek, then Russian).
    expect(shown('Uzbek')).toBeTruthy();
    expect(shown('sinchkov')).toBeTruthy();
    expect(shown('meticulous')).toBeNull();

    press(' ');
    expect(await screen.findByRole('heading', { name: 'meticulous' })).toBeTruthy();
    press('2');
    await screen.findByRole('heading', DONE);
    expect(vi.mocked(recordReview).mock.calls[0]?.[1]).toMatchObject({
      rating: Rating.Remembered,
      exercise: 'recall',
    });
  });

  it('fill the gap checks the typed answer with Enter, accepts a typo, and Enter continues', async () => {
    setup({
      due: [practiceCard('a', { template: 'recall', stability: 10 })],
      items: [item('a', meticulous)],
    });

    await cardReady('Fill the gap');
    const field = screen.getByRole('textbox', { name: 'Your answer' });
    await vi.waitFor(() => expect(document.activeElement).toBe(field));
    // Nothing corrects or marks the answer being tested.
    expect(field.getAttribute('autocomplete')).toBe('off');
    expect(field.getAttribute('autocorrect')).toBe('off');
    expect(field.getAttribute('autocapitalize')).toBe('none');
    expect(field.getAttribute('spellcheck')).toBe('false');
    // Digits and spaces are typing here, not shortcuts.
    await userEvent.type(field, '1 2');
    expect(recordReview).not.toHaveBeenCalled();
    await userEvent.clear(field);

    await userEvent.type(field, 'meticulus{Enter}');
    expect(await findShown('Accepted, check the spelling.')).toBeTruthy();
    expect(shown('meticulus')).toBeTruthy();
    expect(announced()).toContain('Accepted, check the spelling. The answer is meticulous.');

    await vi.waitFor(() => expect(button('Continue')).toBeTruthy());
    press('Enter');
    await screen.findByRole('heading', DONE);
    expect(vi.mocked(recordReview).mock.calls[0]?.[1]).toMatchObject({
      rating: Rating.Remembered,
      exercise: 'fill-gap',
    });
  });

  it('fill the gap grades a wrong answer Forgot and shows the right one', async () => {
    setup({
      due: [practiceCard('a', { template: 'recall', stability: 10 })],
      items: [item('a', meticulous)],
    });

    await cardReady('Fill the gap');
    await userEvent.type(screen.getByRole('textbox', { name: 'Your answer' }), 'careful{Enter}');
    expect(await findShown('Not correct.')).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'meticulous' })).toBeTruthy();

    await userEvent.click(button('Continue'));
    await vi.waitFor(() => expect(grades()).toEqual([['a', Rating.Forgot]]));
    expect(vi.mocked(recordReview).mock.calls[0]?.[1].exercise).toBe('fill-gap');
  });

  it('use it in a sentence shows the AI check and grades by its verdict', async () => {
    const { checkSentence } = setup({
      due: [practiceCard('a', { template: 'recall', stability: 40 })],
      items: [item('a', meticulous)],
    });
    const check: SentenceCheck = {
      verdict: 'minor',
      corrected: 'She is meticulous about her notes.',
      explanation: 'Use "about" after meticulous.',
    };
    checkSentence.mockResolvedValue(check);

    await cardReady('Use it in a sentence');
    expect(shown('meticulous')).toBeTruthy();
    const field = screen.getByRole('textbox', { name: 'Your sentence' });
    await userEvent.type(field, 'She is meticulous on her notes.');
    // Enter twice at once checks the sentence once.
    press('Enter', field);
    press('Enter', field);

    expect(await findShown('Almost correct.')).toBeTruthy();
    expect(shown('She is meticulous on her notes.')).toBeTruthy();
    expect(shown(check.corrected as string)).toBeTruthy();
    expect(shown(check.explanation)).toBeTruthy();
    expect(checkSentence).toHaveBeenCalledExactlyOnceWith(
      { term: 'meticulous', definition: MEANING, sentence: 'She is meticulous on her notes.' },
      { signal: expect.any(AbortSignal) },
    );

    await userEvent.click(button('Continue'));
    await screen.findByRole('heading', DONE);
    expect(vi.mocked(recordReview).mock.calls[0]?.[1]).toMatchObject({
      rating: Rating.Remembered,
      exercise: 'use-it',
    });
  });

  it('falls back to fill the gap when the sentence check fails', async () => {
    const { checkSentence } = setup({
      due: [practiceCard('a', { template: 'recall', stability: 40 })],
      items: [item('a', meticulous)],
    });
    checkSentence.mockRejectedValue(new Error('unavailable'));

    await cardReady('Use it in a sentence');
    await userEvent.type(
      screen.getByRole('textbox', { name: 'Your sentence' }),
      'A meticulous plan.{Enter}',
    );

    expect(await findShown('Could not check your sentence. Fill the gap instead.')).toBeTruthy();
    const field = await screen.findByRole('textbox', { name: 'Your answer' });
    expect(screen.getByRole('heading', { name: 'Fill the gap' })).toBeTruthy();
    await vi.waitFor(() => expect(document.activeElement).toBe(field));
    await userEvent.type(field, 'meticulous{Enter}');
    expect(await findShown('Correct.')).toBeTruthy();
    press('Enter');

    await screen.findByRole('heading', DONE);
    expect(vi.mocked(recordReview).mock.calls[0]?.[1]).toMatchObject({
      rating: Rating.Remembered,
      exercise: 'fill-gap',
    });
  });

  it('apply and answer: the learner answers, then grades', async () => {
    setup({
      due: [
        practiceCard('g', { template: 'apply', due: minutes(-50) }),
        practiceCard('q', { template: 'answer', due: minutes(-40) }),
      ],
      items: [
        item('g', { kind: 'grammar', content: GRAMMAR }),
        item('q', { kind: 'question', content: QUESTION }),
      ],
    });

    await cardReady('Use the rule');
    const prompt = GRAMMAR.prompts[0];
    expect(shown(prompt?.prompt as string)).toBeTruthy();
    // Typing is optional; Enter in the field shows the answer.
    await userEvent.type(screen.getByRole('textbox', { name: 'Your answer' }), 'had study{Enter}');
    expect(await findShown('had studied')).toBeTruthy();
    expect(shown('had study')).toBeTruthy();
    expect(shown(prompt?.explanation as string)).toBeTruthy();
    await userEvent.click(button('Remembered'));

    await cardReady('Answer from memory');
    expect(shown(QUESTION.question)).toBeTruthy();
    expect(shown(QUESTION.summary)).toBeNull();
    press(' ');
    expect(await findShown(QUESTION.summary)).toBeTruthy();
    expect(shown(QUESTION.keyPoints[0] as string)).toBeTruthy();
    press('1');

    await vi.waitFor(() => expect(grades()).toHaveLength(2));
    expect(vi.mocked(recordReview).mock.calls.map(([, review]) => review.exercise)).toEqual([
      'apply',
      'answer',
    ]);
  });
});

describe('Practice: saving and stopping', () => {
  it('keeps the card when its grade is not saved, and saves a grade once', async () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
    setup({ due: [practiceCard('a')], items: [item('a', word('candid'))] });
    const write = deferred<never>();
    vi.mocked(recordReview).mockReturnValueOnce(write.promise);

    await findShown('candid');
    await cardReady(RECOGNIZE);
    press(' ');
    await findShown(MEANING);
    press('2');
    // Pressed again at once, before the screen shows that the first grade is saving.
    press('2');
    await vi.waitFor(() => expect(button('Remembered').getAttribute('aria-busy')).toBe('true'));
    press('2');
    await userEvent.click(button('Remembered'));
    expect(recordReview).toHaveBeenCalledOnce();

    const failure = bug();
    write.fail(failure);
    expect(await screen.findByText('Could not save. Try again.')).toBeTruthy();
    expect(shown('candid')).toBeTruthy();
    await vi.waitFor(() => expect(button('Remembered').getAttribute('aria-busy')).toBeNull());
    // A save that fails for another reason than the connection is reported.
    expect(consoleError).toHaveBeenCalledExactlyOnceWith('Orbit:', failure);

    // The first save did land; only its answer was lost. Saved again, now with the other
    // button, the stored grade stands, and the session goes on with it.
    vi.mocked(recordReview).mockResolvedValueOnce({
      rating: Rating.Remembered,
      schedule: practiceCard('a').fsrs,
    });
    press('1');
    expect(await screen.findByRole('heading', DONE)).toBeTruthy();
    expect(counted()).toEqual([1, 1]);
    expect(Object.keys(numbers())).toEqual(['Card', 'Remembered', 'Time']);
    expect(grades()).toEqual([
      ['a', Rating.Remembered],
      ['a', Rating.Forgot],
    ]);
    // The same review: if the first did reach the server, it is not stored twice.
    expect(reviewIds()).toEqual(['r1', 'r1']);
    consoleError.mockRestore();
  });

  it('waits for the connection to save a grade, and says why', async () => {
    const { setOnline } = setup({ due: [practiceCard('a')], items: [item('a', word('candid'))] });

    await findShown('candid');
    await cardReady(RECOGNIZE);
    press(' ');
    await findShown(MEANING);
    setOnline(false);
    flush();

    expect((button('Remembered') as HTMLButtonElement).disabled).toBe(true);
    expect(shown('No connection. Saving needs the internet.')).toBeTruthy();
    press('2');
    expect(recordReview).not.toHaveBeenCalled();

    setOnline(true);
    flush();
    // Back online, the session goes on where it was: it does not start again.
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(shown(MEANING)).toBeTruthy();
    expect(readItems).toHaveBeenCalledOnce();
    press('2');
    expect(await screen.findByRole('heading', DONE)).toBeTruthy();
  });

  it('does not report a grade that fails because the connection dropped', async () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
    const { setOnline } = setup({ due: [practiceCard('a')], items: [item('a', word('candid'))] });
    const write = deferred<never>();
    vi.mocked(recordReview).mockReturnValueOnce(write.promise);

    await recognize('candid', '2');
    setOnline(false);
    flush();
    write.fail(unavailable);

    expect(await screen.findByText('Could not save. Try again.')).toBeTruthy();
    expect(shown('No connection. Saving needs the internet.')).toBeTruthy();
    expect(consoleError).not.toHaveBeenCalled();
    consoleError.mockRestore();
  });

  it('reports a grade that fails for another reason, also when the connection dropped', async () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
    const { setOnline } = setup({ due: [practiceCard('a')], items: [item('a', word('candid'))] });
    const write = deferred<never>();
    vi.mocked(recordReview).mockReturnValueOnce(write.promise);

    await recognize('candid', '2');
    setOnline(false);
    flush();
    const failure = bug();
    write.fail(failure);

    expect(await screen.findByText('Could not save. Try again.')).toBeTruthy();
    expect(consoleError).toHaveBeenCalledExactlyOnceWith('Orbit:', failure);
    consoleError.mockRestore();
  });

  it('does not check a sentence without a connection', async () => {
    const { setOnline, checkSentence } = setup({
      due: [practiceCard('a', { template: 'recall', stability: 40 })],
      items: [item('a', meticulous)],
    });

    await cardReady('Use it in a sentence');
    setOnline(false);
    flush();
    await userEvent.type(
      screen.getByRole('textbox', { name: 'Your sentence' }),
      'A meticulous plan.{Enter}',
    );

    expect((button('Check') as HTMLButtonElement).disabled).toBe(true);
    expect(shown('No connection. Checking needs the internet.')).toBeTruthy();
    expect(checkSentence).not.toHaveBeenCalled();
  });

  it('Stop ends the session at once; the cards that are left stay due', async () => {
    setup({
      due: ['a', 'b', 'c'].map((id, index) => practiceCard(id, { due: minutes(-50 + index * 10) })),
      items: [item('a', word('candid')), item('b', word('diligent')), item('c', word('frugal'))],
    });

    await recognize('candid', '2');
    await findShown('diligent');
    await userEvent.click(button('Stop'));

    expect(await screen.findByRole('heading', DONE)).toBeTruthy();
    expect(counted()).toEqual([1, 1]);
    expect(recordReview).toHaveBeenCalledOnce();
    // One way on: back to Today, where practice starts again whenever the learner wants.
    expect(screen.getByRole('link', { name: 'Done' }).getAttribute('href')).toBe('/');
    expect(screen.queryAllByRole('button')).toEqual([]);
  });

  it('Escape stops too, but in a layer above the screen it is that layer’s', async () => {
    setup({ due: [practiceCard('a')], items: [item('a', word('candid'))] });
    await findShown('candid');
    await cardReady(RECOGNIZE);

    const dialog = document.createElement('div');
    dialog.setAttribute('role', 'dialog');
    document.body.append(dialog);
    press('Escape', dialog);
    dialog.remove();
    flush();
    expect(screen.queryByRole('heading', DONE)).toBeNull();
    expect(shown('candid')).toBeTruthy();

    press('Escape');
    expect(await screen.findByRole('heading', DONE)).toBeTruthy();
    expect(counted()).toEqual([0, 0]);
    expect(recordReview).not.toHaveBeenCalled();
  });

  it('counts a grade that was saving when the learner stopped', async () => {
    setup({
      due: ['a', 'b', 'c'].map((id, index) => practiceCard(id, { due: minutes(-50 + index * 10) })),
      items: [item('a', word('candid')), item('b', word('diligent')), item('c', word('frugal'))],
    });
    const write = deferred<Awaited<ReturnType<typeof recordReview>>>();

    await recognize('candid', '2');
    expect(await route('Card 2 of 3')).toBeTruthy();
    vi.mocked(recordReview).mockReturnValueOnce(write.promise);
    await recognize('diligent', '2');
    press('Escape');
    expect(await screen.findByRole('heading', DONE)).toBeTruthy();
    expect(counted()).toEqual([1, 1]);

    write.settle({ rating: Rating.Remembered, schedule: practiceCard('b').fsrs });
    await vi.waitFor(() => expect(counted()).toEqual([2, 2]));
  });

  it('says when a grade that was saving at the stop is not saved', async () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
    setup({ due: [practiceCard('a')], items: [item('a', word('candid'))] });
    const write = deferred<never>();
    vi.mocked(recordReview).mockReturnValueOnce(write.promise);

    await recognize('candid', '2');
    press('Escape');
    expect(await screen.findByRole('heading', DONE)).toBeTruthy();
    write.fail(new Error('unavailable'));

    expect(await screen.findByText('Could not save. Try again.')).toBeTruthy();
    expect(counted()).toEqual([0, 0]);
    consoleError.mockRestore();
  });

  it.each([
    {
      reason: 'it was practised on another device since the session read it',
      error: () => new ReviewedElsewhereError(),
      notice: 'This card was practised on another device, so it is skipped here.',
    },
    {
      reason: 'it is gone or damaged',
      error: () => new CardUnavailableError('users/u1/cards/a-recognize'),
      notice: 'This card could not be read, so it is skipped.',
    },
  ])('skips a card when $reason, and does not count it', async ({ error, notice }) => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
    setup({
      due: [practiceCard('a', { due: minutes(-50) }), practiceCard('b', { due: minutes(-40) })],
      items: [item('a', word('candid')), item('b', word('diligent'))],
    });
    vi.mocked(recordReview).mockRejectedValueOnce(error());

    await recognize('candid', '2');
    expect(await screen.findByText(notice)).toBeTruthy();
    expect(await route('Card 1 of 1')).toBeTruthy();
    await recognize('diligent', '2');

    await vi.waitFor(() => expect(counted()).toEqual([1, 1]));
    // The data layer reports a damaged card; the screen does not report it again.
    expect(consoleError).not.toHaveBeenCalled();
    consoleError.mockRestore();
  });

  it('stops a sentence check that is still running when the learner stops', async () => {
    const { checkSentence } = setup({
      due: [practiceCard('a', { template: 'recall', stability: 40 })],
      items: [item('a', meticulous)],
    });
    checkSentence.mockReturnValue(new Promise(() => {}));

    await cardReady('Use it in a sentence');
    await userEvent.type(
      screen.getByRole('textbox', { name: 'Your sentence' }),
      'A meticulous plan.{Enter}',
    );
    press('Escape');

    expect(await screen.findByRole('heading', DONE)).toBeTruthy();
    expect(checkSentence.mock.calls[0]?.[1]?.signal?.aborted).toBe(true);
  });

  it('stops with Escape while typing an answer', async () => {
    setup({
      due: [practiceCard('a', { template: 'recall', stability: 10 })],
      items: [item('a', meticulous)],
    });

    await cardReady('Fill the gap');
    await userEvent.type(screen.getByRole('textbox', { name: 'Your answer' }), 'meti{Escape}');

    expect(await screen.findByRole('heading', DONE)).toBeTruthy();
    expect(recordReview).not.toHaveBeenCalled();
  });

  it('skips no card for good when another device practised it before its next step', async () => {
    // The card is in its learning steps, so the stale copy still looks due. It must not come
    // again and again: every grade of it would be refused.
    setup({
      due: [practiceCard('a', { learning: true })],
      items: [item('a', word('candid'))],
    });
    vi.mocked(recordReview).mockRejectedValue(new ReviewedElsewhereError());

    await recognize('candid', '2');
    expect(await screen.findByRole('heading', DONE)).toBeTruthy();
    expect(recordReview).toHaveBeenCalledOnce();
  });
});

describe('Practice: which cards come', () => {
  it('shows one card of a sibling group in a session', async () => {
    setup({
      due: [
        practiceCard('a', { siblingKey: 'g', due: minutes(-50) }),
        practiceCard('b', { siblingKey: 'g', due: minutes(-40) }),
        practiceCard('c', { due: minutes(-30) }),
      ],
      items: [item('a', word('candid')), item('b', word('diligent')), item('c', word('frugal'))],
    });

    expect(await route('Card 1 of 2')).toBeTruthy();
    await recognize('candid', '2');
    await recognize('frugal', '2');
    // b is still due, but it is a's sibling.
    expect(await screen.findByRole('heading', DONE)).toBeTruthy();
    expect(itemReads()).toEqual([['a', 'c']]);
  });

  it('practises one topic, with its own new cards', async () => {
    vi.mocked(newCardsStream).mockReturnValue((next) => {
      next([practiceCard('n', { fresh: true, topicIds: ['t1'] })]);
      return () => {};
    });
    setup({
      path: '/practice?topic=t1',
      due: [practiceCard('a', { topicIds: ['t1'] }), practiceCard('b')],
      fresh: [practiceCard('m', { fresh: true })],
      items: ['a', 'b', 'm', 'n'].map((id) => item(id, word(`term ${id}`))),
    });

    expect(await route('Card 1 of 1')).toBeTruthy();
    expect(newCardsStream).toHaveBeenCalledWith(STORE, 't1');
    await vi.waitFor(() => expect(cardsAhead).toHaveBeenCalledOnce());
    expect(vi.mocked(cardsAhead).mock.calls[0]?.[2]).toMatchObject({ topicId: 't1' });
    expect(itemReads()).toEqual([['a', 'n']]);
  });

  it('prepares the next cards while the learner practises, a few at a time', async () => {
    const ids = Array.from({ length: 12 }, (_, index) => `c${String(index).padStart(2, '0')}`);
    setup({
      due: ids.map((id, index) => practiceCard(id, { due: minutes(-50 + index) })),
      items: ids.map((id) => item(id, word(`term ${id}`))),
    });

    expect(await route('Card 1 of 12')).toBeTruthy();
    expect(itemReads()).toEqual([ids.slice(0, 10)]);
    for (const id of ids.slice(0, 5)) await recognize(`term ${id}`, '2');
    expect(await route('Card 6 of 12')).toBeTruthy();
    expect(itemReads()).toHaveLength(1);
    // Four cards are left in the queue: the last two of the twelve are read now.
    await recognize('term c05', '2');
    await vi.waitFor(() => expect(itemReads()[1]).toEqual(ids.slice(10)));
    for (const id of ids.slice(6)) await recognize(`term ${id}`, '2');
    expect(await screen.findByRole('heading', DONE)).toBeTruthy();
    expect(counted()).toEqual([12, 12]);
  });

  it('keeps every card when grades are stored while the next ones are read', async () => {
    const ids = Array.from({ length: 12 }, (_, index) => `c${String(index).padStart(2, '0')}`);
    setup({
      due: ids.map((id, index) => practiceCard(id, { due: minutes(-50 + index) })),
      items: ids.map((id) => item(id, word(`term ${id}`))),
    });
    for (const id of ids.slice(0, 5)) await recognize(`term ${id}`, '2');

    // The sixth grade starts the next read, and two more are stored before it answers.
    const read = deferred<Item[]>();
    vi.mocked(readItems).mockReturnValueOnce(read.promise);
    await recognize('term c05', '2');
    await vi.waitFor(() => expect(itemReads()[1]).toEqual(ids.slice(10)));
    for (const id of ['c06', 'c07']) await recognize(`term ${id}`, '2');
    read.settle(ids.slice(10).map((id) => item(id, word(`term ${id}`))));

    for (const id of ids.slice(8)) await recognize(`term ${id}`, '2');
    expect(await screen.findByRole('heading', DONE)).toBeTruthy();
    expect(grades().map(([id]) => id)).toEqual(ids);
  });

  it('goes on with the cards of the new day when midnight passes', async () => {
    const { startDay } = setup({
      due: [practiceCard('a')],
      items: [item('a', word('candid')), item('b', word('diligent'))],
    });
    await findShown('candid');
    const today = deferred<Card[]>();
    startDay(today.promise);

    await recognize('candid', '2');
    // The session does not end before the new day's cards are known.
    await vi.waitFor(() => expect(document.querySelector('[aria-busy="true"]')).not.toBeNull());
    today.settle([practiceCard('b')]);
    await recognize('diligent', '2');
    await vi.waitFor(() => expect(counted()).toEqual([2, 2]));
  });

  it('reads the cards that are not due yet a page at a time', async () => {
    const page = ['a', 'b', 'c'].map((id, index) =>
      practiceCard(id, { due: minutes(60 + index), stability: 3 + index }),
    );
    // Every card of the second page is damaged; more cards still follow it.
    const third = vi.fn(async () => pageOf([practiceCard('d', { due: minutes(90) })]));
    const second = vi.fn(async () => pageOf([], third));
    vi.mocked(cardsAhead).mockResolvedValue(pageOf(page, second));
    setup({ items: ['a', 'b', 'c', 'd'].map((id) => item(id, word(`term ${id}`))) });

    for (const id of ['a', 'b', 'c', 'd']) await recognize(`term ${id}`, '2');
    expect(await screen.findByRole('heading', DONE)).toBeTruthy();
    for (const read of [cardsAhead, second, third]) expect(read).toHaveBeenCalledOnce();
  });

  it('reads more pages of new cards while siblings fill them', async () => {
    const sibling = (id: string) => practiceCard(id, { fresh: true, siblingKey: 'g' });
    const first = [sibling('n1'), sibling('n2')];
    const third = vi.fn(async () => pageOf([practiceCard('n5', { fresh: true })]));
    vi.mocked(newCardsAfter).mockResolvedValue(pageOf([sibling('n3'), sibling('n4')], third));
    setup({
      fresh: first,
      items: ['n1', 'n2', 'n3', 'n4', 'n5'].map((id) => item(id, word(`term ${id}`))),
    });

    await findShown('term n1');
    await vi.waitFor(() => expect(itemReads()).toEqual([['n1'], ['n5']]));
    expect(newCardsAfter).toHaveBeenCalledExactlyOnceWith(STORE, first[1], { topicId: undefined });
    expect(third).toHaveBeenCalledOnce();
  });

  it('goes on without new cards when four more pages hold only siblings', async () => {
    const sibling = (id: string) => practiceCard(id, { fresh: true, siblingKey: 'g' });
    // Every page leads to another one like it.
    const more = vi.fn(async () => pageOf([sibling('n3')], more));
    vi.mocked(newCardsAfter).mockImplementation(more);
    vi.mocked(cardsAhead).mockResolvedValue(pageOf([practiceCard('x', { due: minutes(60) })]));
    setup({
      fresh: [sibling('n1'), sibling('n2')],
      items: ['n1', 'x'].map((id) => item(id, word(`term ${id}`))),
    });

    await recognize('term n1', '2');
    await recognize('term x', '2');
    expect(await screen.findByRole('heading', DONE)).toBeTruthy();
    expect(more).toHaveBeenCalledTimes(4);
  });

  it('shows no new cards, and reads none, when they are turned off', async () => {
    setup({
      due: [practiceCard('a')],
      fresh: [practiceCard('n1', { fresh: true }), practiceCard('n2', { fresh: true })],
      settings: { ...DEFAULT_SETTINGS, session: { newCards: 0 } },
      items: ['a', 'n1', 'n2'].map((id) => item(id, word(`term ${id}`))),
    });

    await recognize('term a', '2');
    expect(await screen.findByRole('heading', DONE)).toBeTruthy();
    expect(itemReads()).toEqual([['a']]);
    expect(newCardsAfter).not.toHaveBeenCalled();
  });

  it('leaves out a card whose item was archived on another device', async () => {
    setup({
      due: [practiceCard('a', { due: minutes(-50) }), practiceCard('b', { due: minutes(-40) })],
      items: [item('a', word('candid'), { status: 'archived' }), item('b', word('diligent'))],
    });

    expect(await route('Card 1 of 1')).toBeTruthy();
    expect(await findShown('diligent')).toBeTruthy();
  });
});

describe('Practice: a read that fails during the session', () => {
  const start = () =>
    setup({
      due: [practiceCard('a', { due: minutes(-50) }), practiceCard('b', { due: minutes(-40) })],
      items: ['a', 'b', 'x'].map((id) => item(id, word(`term ${id}`))),
    });
  let consoleError: ReturnType<typeof vi.spyOn>;
  beforeEach(() => {
    consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
  });
  afterEach(() => {
    consoleError.mockRestore();
  });

  it('does not disturb the learner while cards are left; the next card tries again', async () => {
    vi.mocked(cardsAhead)
      .mockRejectedValueOnce(unavailable)
      .mockResolvedValue(pageOf([practiceCard('x', { due: minutes(60) })]));
    start();

    await vi.waitFor(() => expect(cardsAhead).toHaveBeenCalledOnce());
    await recognize('term a', '2');
    await vi.waitFor(() => expect(cardsAhead).toHaveBeenCalledTimes(2));
    await recognize('term b', '2');
    await recognize('term x', '2');
    await vi.waitFor(() => expect(counted()).toEqual([3, 3]));
    expect(consoleError).not.toHaveBeenCalled();
  });

  it('says so when no card is left, and Try again goes on with the same session', async () => {
    const failure = bug();
    vi.mocked(cardsAhead).mockRejectedValue(failure);
    start();

    await recognize('term a', '2');
    await recognize('term b', '2');
    expect(await findShown('Could not load the next card.')).toBeTruthy();
    expect(announced()).toContain('Could not load the next card.');
    expect(consoleError).toHaveBeenCalledWith('Orbit:', failure);

    vi.mocked(cardsAhead).mockResolvedValue(pageOf([practiceCard('x', { due: minutes(60) })]));
    await userEvent.click(button('Try again'));
    expect(await route('Card 3')).toBeTruthy();
    await recognize('term x', '2');
    await vi.waitFor(() => expect(counted()).toEqual([3, 3]));
  });

  it('lets the learner stop there, with the grades so far', async () => {
    vi.mocked(cardsAhead).mockRejectedValue(unavailable);
    start();

    await recognize('term a', '2');
    await recognize('term b', '1');
    // The forgotten card comes back at once, as no other card is left.
    expect(await route('Card 3')).toBeTruthy();
    await recognize('term b', '2');
    await findShown('Could not load the next card.');
    await userEvent.click(button('Stop'));

    expect(await screen.findByRole('heading', DONE)).toBeTruthy();
    expect(counted()).toEqual([2, 1]);
  });

  it('stops on Escape there', async () => {
    vi.mocked(cardsAhead).mockRejectedValue(unavailable);
    start();

    await recognize('term a', '2');
    await recognize('term b', '2');
    await findShown('Could not load the next card.');
    press('Escape');
    await vi.waitFor(() => expect(counted()).toEqual([2, 2]));
  });

  it('keeps Stop and Escape while it tries again', async () => {
    vi.mocked(cardsAhead).mockRejectedValue(unavailable);
    start();
    await recognize('term a', '2');
    await recognize('term b', '2');
    await findShown('Could not load the next card.');

    vi.mocked(cardsAhead).mockReturnValue(new Promise(() => {}));
    await userEvent.click(button('Try again'));
    await vi.waitFor(() => expect(document.querySelector('[aria-busy="true"]')).not.toBeNull());
    // A link to Today would leave without the summary.
    expect(button('Stop')).toBeTruthy();
    expect(screen.queryByRole('link', { name: 'Today' })).toBeNull();
    press('Escape');
    await vi.waitFor(() => expect(counted()).toEqual([2, 2]));
  });

  it('reads again when the connection returns and no card is left', async () => {
    const lost = deferred<CardsPage>();
    vi.mocked(cardsAhead)
      .mockReturnValueOnce(lost.promise)
      .mockResolvedValue(pageOf([practiceCard('x', { due: minutes(60) })]));
    const { setOnline } = start();
    await recognize('term a', '2');
    await recognize('term b', '2');
    await vi.waitFor(() => expect(document.querySelector('[aria-busy="true"]')).not.toBeNull());

    // A short drop: the read that ran through it fails only after the connection is back.
    setOnline(false);
    flush();
    setOnline(true);
    await findShown('term x');
    lost.fail(unavailable);
    await recognize('term x', '2');
    await vi.waitFor(() => expect(counted()).toEqual([3, 3]));
  });
});

describe('Practice: states', () => {
  it('shows a skeleton while loading, then says when there is no card to practise', async () => {
    const changes: MutationRecord[] = [];
    const observer = new MutationObserver((records) => changes.push(...records));
    observer.observe(document.body, { subtree: true, childList: true, characterData: true });
    const { promise, settle } = deferred<void>();
    const { history } = setup({
      loading: promise,
      due: [practiceCard('a')],
      // Archived on another device: its card is left out.
      items: [item('a', word('candid'), { status: 'archived' })],
    });

    const loading = await screen.findByText('Loading');
    changes.push(...observer.takeRecords());
    observer.disconnect();
    expect(document.querySelector('[aria-busy="true"]')).not.toBeNull();
    // Said by the page, not from inside the busy region, which screen readers wait out.
    expect(loading.closest('[aria-busy="true"]')).toBeNull();
    // The region was on the page, empty, before it spoke: only a change to it is announced.
    expect(changes.some((change) => loading.contains(change.target))).toBe(true);

    settle();
    expect(await findShown('No cards to practise.')).toBeTruthy();
    expect(announced()).toContain('No cards to practise.');
    await userEvent.click(screen.getByRole('link', { name: 'Back to Today' }));
    expect(history.get()).toBe('/');
  });

  it('reads nothing more after the learner leaves while the session loads', async () => {
    const { promise, settle } = deferred<void>();
    setup({ loading: promise, due: [practiceCard('a')], items: [item('a', word('candid'))] });

    await screen.findByText('Loading');
    await userEvent.click(screen.getByRole('link', { name: 'Today' }));
    expect(await findShown('Today screen')).toBeTruthy();
    settle();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(readItems).not.toHaveBeenCalled();
  });

  it('starts nothing when the connection returns just before the learner leaves', async () => {
    // Offline, the lists wait for the server: a start that read them could wait for good.
    const lists = deferred<void>();
    const { setOnline, settings, unmount } = setup({
      online: false,
      loading: lists.promise,
      due: [practiceCard('a')],
      items: [item('a', word('candid'))],
    });
    expect(await findShown(NOT_STARTED)).toBeTruthy();

    // The returning connection queues a start; the learner leaves before it runs.
    setOnline(true);
    flush();
    settings.mockClear();
    unmount();
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(settings).not.toHaveBeenCalled();
  });

  it('says at once that the session cannot start offline, and starts when the connection returns', async () => {
    const { promise, settle } = deferred<void>();
    const { setOnline } = setup({
      online: false,
      // Offline, the lists wait for the server.
      loading: promise,
      due: [practiceCard('a')],
      items: [item('a', word('candid'))],
    });

    expect(await findShown(NOT_STARTED)).toBeTruthy();
    await vi.waitFor(() => expect(announced()).toContain(NOT_STARTED));
    setOnline(true);
    settle();
    expect(await findShown('candid')).toBeTruthy();
  });

  it('reports a start that fails offline for another reason than the connection', async () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
    setup({ online: false, due: [practiceCard('a')], items: [item('a', word('candid'))] });
    const failure = bug();
    vi.mocked(readItems).mockRejectedValueOnce(failure);

    expect(await findShown(NOT_STARTED)).toBeTruthy();
    await waitFor(() => expect(consoleError).toHaveBeenCalledExactlyOnceWith('Orbit:', failure));
    consoleError.mockRestore();
  });

  // Firestore reconnects a moment after the browser is online; until then, reads fail.
  describe('when the connection returns', () => {
    /** Starts offline with a read that fails, then comes back online. */
    async function reconnect() {
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
      const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
      const started = setup({
        online: false,
        due: [practiceCard('a')],
        items: [item('a', word('candid'))],
      });
      vi.mocked(readItems).mockRejectedValueOnce(unavailable).mockRejectedValueOnce(unavailable);
      expect(await findShown(NOT_STARTED)).toBeTruthy();
      await waitFor(() => expect(readItems).toHaveBeenCalledOnce());
      started.setOnline(true);
      await waitFor(() => expect(readItems).toHaveBeenCalledTimes(2));
      return { ...started, consoleError };
    }

    it('tries again a moment later, loading meanwhile, and starts', async () => {
      const { consoleError } = await reconnect();

      expect(shown(NOT_STARTED)).toBeNull();
      expect(document.querySelector('[aria-busy="true"]')).not.toBeNull();
      await vi.advanceTimersByTimeAsync(1000);
      expect(await findShown('candid')).toBeTruthy();
      expect(readItems).toHaveBeenCalledTimes(3);
      // The start that failed offline is expected, and the screen said so: it is not reported.
      expect(consoleError).not.toHaveBeenCalled();
    });

    it('says it could not start when the tries of the next 15 seconds fail', async () => {
      const { consoleError } = await reconnect();
      vi.mocked(readItems).mockRejectedValue(unavailable);

      await vi.advanceTimersByTimeAsync(1000 + 2000 + 4000);
      expect(shown(NOT_STARTED)).toBeNull();
      await vi.advanceTimersByTimeAsync(8000);
      expect(await findShown(NOT_STARTED)).toBeTruthy();
      expect(button('Try again')).toBeTruthy();
      expect(readItems).toHaveBeenCalledTimes(1 + 5);
      // The connection is the cause, and the screen says so: it is not reported.
      expect(consoleError).not.toHaveBeenCalled();
    });

    it('tries again too when the start was still waiting for the lists', async () => {
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
      const lists = deferred<void>();
      const { setOnline } = setup({
        online: false,
        loading: lists.promise,
        due: [practiceCard('a')],
        items: [item('a', word('candid'))],
      });
      vi.mocked(readItems).mockRejectedValueOnce(unavailable);

      expect(await findShown(NOT_STARTED)).toBeTruthy();
      setOnline(true);
      lists.settle();
      await waitFor(() => expect(readItems).toHaveBeenCalledOnce());
      await vi.advanceTimersByTimeAsync(1000);
      expect(await findShown('candid')).toBeTruthy();
    });

    it('lets a start that a newer one replaced fail quietly', async () => {
      const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
      const { setOnline } = setup({ due: [practiceCard('a')], items: [item('a', word('candid'))] });
      const first = deferred<Item[]>();
      vi.mocked(readItems).mockReturnValueOnce(first.promise);
      await waitFor(() => expect(readItems).toHaveBeenCalledOnce());

      // The connection drops and returns while the first start reads: a new start replaces it.
      setOnline(false);
      flush();
      setOnline(true);
      expect(await findShown('candid')).toBeTruthy();
      first.fail(unavailable);
      await new Promise((resolve) => setTimeout(resolve, 0));
      expect(shown('candid')).toBeTruthy();
      expect(shown(NOT_STARTED)).toBeNull();
      expect(consoleError).not.toHaveBeenCalled();
      consoleError.mockRestore();
    });

    it('keeps the cards that the current start read, not a replaced one', async () => {
      const page = ['a', 'b', 'c'].map((id, index) =>
        practiceCard(id, { due: minutes(60 + index), stability: 3 + index }),
      );
      const first = deferred<CardsPage>();
      const second = vi.fn(async () => pageOf([]));
      vi.mocked(cardsAhead)
        .mockReturnValueOnce(first.promise)
        .mockResolvedValueOnce(pageOf(page, second));
      const { setOnline } = setup({
        items: ['a', 'b', 'c'].map((id) => item(id, word(`term ${id}`))),
      });
      await waitFor(() => expect(cardsAhead).toHaveBeenCalledOnce());

      setOnline(false);
      flush();
      setOnline(true);
      await findShown('term a');
      await waitFor(() => expect(second).toHaveBeenCalledOnce());
      // The replaced start's read answers late, as if more cards followed: nobody listens.
      const late = vi.fn(async () => pageOf([]));
      first.settle(pageOf([page[0] as Card], late));
      for (const id of ['a', 'b', 'c']) await recognize(`term ${id}`, '2');
      await vi.waitFor(() => expect(counted()).toEqual([3, 3]));
      expect(cardsAhead).toHaveBeenCalledTimes(2);
      expect(second).toHaveBeenCalledOnce();
      expect(late).not.toHaveBeenCalled();
    });

    it('leaves no try waiting after a newer start, or after leaving the screen', async () => {
      const { setOnline } = await reconnect();
      vi.mocked(readItems).mockRejectedValue(unavailable);

      // The connection drops and returns again: a new start replaces the waiting one.
      setOnline(false);
      flush();
      setOnline(true);
      await waitFor(() => expect(readItems).toHaveBeenCalledTimes(3));
      await vi.advanceTimersByTimeAsync(0);
      expect(vi.getTimerCount()).toBe(1);

      screen.getByRole('link', { name: 'Today' }).click();
      await vi.advanceTimersByTimeAsync(0);
      expect(await findShown('Today screen')).toBeTruthy();
      expect(vi.getTimerCount()).toBe(0);
      await vi.advanceTimersByTimeAsync(20_000);
      expect(readItems).toHaveBeenCalledTimes(3);
    });
  });

  it('says when the session could not start, and Try again starts it', async () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
    setup({ due: [practiceCard('a')], items: [item('a', word('candid'))] });
    const failure = bug();
    vi.mocked(readItems).mockRejectedValueOnce(failure);

    expect(await findShown(NOT_STARTED)).toBeTruthy();
    expect(shown('Check your connection and try again.')).toBeTruthy();
    // A failure that is not the connection's is reported.
    expect(consoleError).toHaveBeenCalledExactlyOnceWith('Orbit:', failure);
    await userEvent.click(button('Try again'));

    expect(await findShown('candid')).toBeTruthy();
    consoleError.mockRestore();
  });
});
