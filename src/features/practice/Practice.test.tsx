import { createRouter, memoryHistory } from '@solidjs/router';
import { screen } from '@testing-library/dom';
import userEvent from '@testing-library/user-event';
import { createMemo, createSignal, flush, Loading } from 'solid-js';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AiClient } from '~/ai/client';
import { cardsAhead, newCardsAfter, newCardsStream } from '~/data/cards';
import { readItems } from '~/data/items';
import { recordReview } from '~/data/reviews';
import type { Card, Item, KindContent } from '~/data/schemas';
import type { UserStore } from '~/data/store';
import type { SentenceCheck } from '~/domain/content';
import { NEW_DRAFT } from '~/domain/draft';
import { type ItemKind, Rating, type Template } from '~/domain/model';
import { createSchedulers } from '~/domain/scheduler';
import { DEFAULT_SETTINGS, type Settings } from '~/domain/settings';
import { AppContext, type AppServices } from '~/features/context';
import { card, minutes, NOW } from '~/test/cards';
import { GRAMMAR, QUESTION, VOCAB } from '~/test/content';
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
vi.mock('~/data/items', () => ({ readItems: vi.fn() }));
vi.mock('~/data/reviews', () => ({ recordReview: vi.fn() }));

const schedulers = createSchedulers();
beforeAll(() => schedulers.ready());

const STORE = {} as UserStore;
const MEANING = 'Very careful about every small detail.';
const RECOGNIZE = 'What does it mean in this sentence?';

interface CardChange {
  template?: Template;
  stability?: number;
  due?: Date;
  fresh?: boolean;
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
    fsrs: { ...base.fsrs, stability: change.stability ?? base.fsrs.stability },
  };
}

function item(id: string, content: KindContent, change: Partial<Item> = {}): Item {
  return {
    id,
    lang: 'en',
    text: id,
    source: 'text',
    context: {},
    topicIds: [],
    status: 'active',
    draft: NEW_DRAFT,
    contentVersion: 1,
    level: 'master',
    parentId: null,
    siblingKey: id,
    createdAt: NOW,
    updatedAt: NOW,
    approvedAt: NOW,
    ...content,
    ...change,
  } as Item;
}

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
}

function setup(start: Start = {}) {
  const [due, setDue] = createSignal(start.due ?? []);
  const [fresh] = createSignal(start.fresh ?? []);
  const [online, setOnline] = createSignal(true);
  let time = NOW.getTime();
  const items = new Map((start.items ?? []).map((entry) => [entry.id, entry]));
  vi.mocked(readItems).mockImplementation(async (_store, ids) =>
    ids.flatMap((id) => items.get(id) ?? []),
  );
  // As in the app, a graded card leaves the due list: its next review is later.
  vi.mocked(recordReview).mockImplementation(async (_store, review, scheduler, now) => {
    setDue((cards) => cards.filter((entry) => entry.id !== review.card.id));
    return scheduler.review(review.card.fsrs, review.card.id, review.rating, now).schedule;
  });
  const checkSentence = vi.fn<AiClient['checkSentence']>();
  const refreshEstimate = vi.fn();
  const history = memoryHistory(start.path ?? '/practice');
  const Router = createRouter({
    history,
    routes: [
      { path: '/', component: () => <p>Today screen</p> },
      { path: '/practice', component: Practice },
    ],
  });
  renderTest(() => {
    const loaded = createMemo(async () => {
      await start.loading;
      return schedulers;
    });
    const app: AppServices = {
      account: () => ({ uid: 'u1', name: 'Kim', email: null, photoUrl: null }),
      store: STORE,
      now: () => new Date(time),
      clock: () => new Date(time),
      online,
      prefs: { voices: () => ({ us: undefined, uk: undefined }), setVoice: () => {} },
      ai: { checkSentence } as unknown as AiClient,
      settings: () => start.settings ?? DEFAULT_SETTINGS,
      showTheme: () => {},
      topics: () => [],
      inbox: () => [],
      practice: {
        due,
        fresh,
        estimate: () => () => 30,
        refreshEstimate,
        schedulers: loaded,
      },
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
    refreshEstimate,
    /** Moves the clock on. */
    wait: (ms: number) => {
      time += ms;
    },
  };
}

/** Text on screen, not its copy in the screen reader's live region. */
const SHOWN = { ignore: '.visually-hidden, script, style' };
const findShown = (text: string) => screen.findByText(text, SHOWN);
const shown = (text: string) => screen.queryByText(text, SHOWN);

/** What the screen's hidden live regions say. */
const announced = () =>
  Array.from(document.querySelectorAll('.visually-hidden[role="status"]'))
    .map((region) => region.textContent ?? '')
    .filter((text) => text !== '');

const press = (key: string, target: EventTarget = document.activeElement ?? document.body) =>
  target.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));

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
  vi.mocked(cardsAhead).mockResolvedValue([]);
  vi.mocked(newCardsAfter).mockResolvedValue([]);
  vi.mocked(newCardsStream).mockReturnValue((next) => {
    next([]);
    return () => {};
  });
});

afterEach(() => {
  clearToasts();
});

describe('Practice: a session', () => {
  it('runs the session one card at a time, stores each grade, and ends with the summary', async () => {
    const a = practiceCard('a', { due: minutes(-50) });
    const b = practiceCard('b', { due: minutes(-40) });
    const { history, refreshEstimate } = setup({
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

    expect(await screen.findByRole('heading', { name: 'Session done.' })).toBeTruthy();
    expect(shown('2 cards. You remembered 2.')).toBeTruthy();
    expect(shown('It took less than a minute.')).toBeTruthy();
    expect(shown('Forgot this time')).toBeNull();
    // Both cards were practised: nothing is left for Practise more.
    expect(screen.queryByRole('button', { name: 'Practise more' })).toBeNull();

    const reviews = vi.mocked(recordReview).mock.calls;
    expect(reviews[0]).toEqual([
      STORE,
      {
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
    expect(refreshEstimate).toHaveBeenCalledOnce();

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

    expect(await screen.findByRole('heading', { name: 'Session done.' })).toBeTruthy();
    expect(grades()).toEqual([
      ['a', Rating.Forgot],
      ['b', Rating.Remembered],
      ['c', Rating.Remembered],
      ['d', Rating.Remembered],
      ['a', Rating.Remembered],
      ['e', Rating.Remembered],
    ]);
    // A card counts once, by its first grade.
    expect(shown('5 cards. You remembered 4.')).toBeTruthy();
    const forgot = screen.getByRole('region', { name: 'Forgot this time' });
    expect(forgot.querySelectorAll('li')).toHaveLength(1);
    expect(forgot.textContent).toContain('candid');
  });

  it('ends after the card in progress when the time is up, and offers the rest', async () => {
    const { wait } = setup({
      due: [practiceCard('a', { due: minutes(-50) }), practiceCard('b', { due: minutes(-40) })],
      items: [item('a', word('candid')), item('b', word('diligent'))],
      settings: { ...DEFAULT_SETTINGS, session: { minutes: 5, newCards: 10 } },
    });

    await findShown('candid');
    wait(5 * 60_000);
    await recognize('candid', '2');

    expect(await screen.findByRole('heading', { name: 'Session done.' })).toBeTruthy();
    expect(shown('1 card. You remembered 1.')).toBeTruthy();
    expect(shown('It took 5 minutes.')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Practise more' })).toBeTruthy();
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
    await screen.findByRole('heading', { name: 'Session done.' });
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
    await screen.findByRole('heading', { name: 'Session done.' });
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
    await userEvent.type(
      screen.getByRole('textbox', { name: 'Your sentence' }),
      'She is meticulous on her notes.{Enter}',
    );

    expect(await findShown('Almost correct.')).toBeTruthy();
    expect(shown('She is meticulous on her notes.')).toBeTruthy();
    expect(shown(check.corrected as string)).toBeTruthy();
    expect(shown(check.explanation)).toBeTruthy();
    expect(checkSentence).toHaveBeenCalledWith(
      { term: 'meticulous', definition: MEANING, sentence: 'She is meticulous on her notes.' },
      { signal: expect.any(AbortSignal) },
    );

    await userEvent.click(button('Continue'));
    await screen.findByRole('heading', { name: 'Session done.' });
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

    await screen.findByRole('heading', { name: 'Session done.' });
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

    await recognize('candid', '2');
    await vi.waitFor(() => expect(button('Remembered').getAttribute('aria-busy')).toBe('true'));
    press('2');
    await userEvent.click(button('Remembered'));
    expect(recordReview).toHaveBeenCalledOnce();

    write.fail(new Error('unavailable'));
    expect(await screen.findByText('Could not save. Try again.')).toBeTruthy();
    expect(shown('candid')).toBeTruthy();
    await vi.waitFor(() => expect(button('Remembered').getAttribute('aria-busy')).toBeNull());

    press('2');
    expect(await screen.findByRole('heading', { name: 'Session done.' })).toBeTruthy();
    expect(recordReview).toHaveBeenCalledTimes(2);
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
    press('2');
    expect(await screen.findByRole('heading', { name: 'Session done.' })).toBeTruthy();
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

  it('Stop and Escape end the session at once; Practise more goes on with the rest', async () => {
    setup({
      due: ['a', 'b', 'c'].map((id, index) => practiceCard(id, { due: minutes(-50 + index * 10) })),
      items: [item('a', word('candid')), item('b', word('diligent')), item('c', word('frugal'))],
    });

    await recognize('candid', '2');
    await findShown('diligent');
    await userEvent.click(button('Stop'));

    expect(await screen.findByRole('heading', { name: 'Session done.' })).toBeTruthy();
    expect(shown('1 card. You remembered 1.')).toBeTruthy();
    expect(recordReview).toHaveBeenCalledOnce();

    // The next session leaves out the card practised in this sitting.
    await userEvent.click(button('Practise more'));
    expect(await route('Card 1 of 2')).toBeTruthy();
    expect(await findShown('diligent')).toBeTruthy();
    await cardReady(RECOGNIZE);

    // Escape in a layer above the screen is that layer's.
    const dialog = document.createElement('div');
    dialog.setAttribute('role', 'dialog');
    document.body.append(dialog);
    press('Escape', dialog);
    dialog.remove();
    flush();
    expect(screen.queryByRole('heading', { name: 'Session done.' })).toBeNull();
    expect(shown('diligent')).toBeTruthy();

    press('Escape');
    expect(await screen.findByRole('heading', { name: 'Session done.' })).toBeTruthy();
    expect(shown('No cards were graded.')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Practise more' })).toBeTruthy();
    expect(recordReview).toHaveBeenCalledOnce();
  });

  it('counts a grade that was saving when the learner stopped', async () => {
    const { refreshEstimate } = setup({
      due: [practiceCard('a', { due: minutes(-50) }), practiceCard('b', { due: minutes(-40) })],
      items: [item('a', word('candid')), item('b', word('diligent'))],
    });
    const write = deferred<Awaited<ReturnType<typeof recordReview>>>();
    vi.mocked(recordReview).mockReturnValueOnce(write.promise);

    await recognize('candid', '2');
    press('Escape');
    expect(await screen.findByRole('heading', { name: 'Session done.' })).toBeTruthy();
    expect(shown('No cards were graded.')).toBeTruthy();
    expect(refreshEstimate).not.toHaveBeenCalled();

    write.settle(practiceCard('a').fsrs);
    expect(await findShown('1 card. You remembered 1.')).toBeTruthy();
    // Duration estimates follow the review stored after the stop.
    expect(refreshEstimate).toHaveBeenCalledOnce();
    // The rest is still there for Practise more.
    expect(screen.getByRole('button', { name: 'Practise more' })).toBeTruthy();
  });

  it('stops with Escape while typing an answer', async () => {
    setup({
      due: [practiceCard('a', { template: 'recall', stability: 10 })],
      items: [item('a', meticulous)],
    });

    await cardReady('Fill the gap');
    await userEvent.type(screen.getByRole('textbox', { name: 'Your answer' }), 'meti{Escape}');

    expect(await screen.findByRole('heading', { name: 'Session done.' })).toBeTruthy();
    expect(recordReview).not.toHaveBeenCalled();
  });

  it('leaves out the siblings of the cards practised in this sitting', async () => {
    setup({
      due: [
        practiceCard('a', { siblingKey: 'g', due: minutes(-50) }),
        practiceCard('b', { siblingKey: 'g', due: minutes(-40) }),
        practiceCard('c', { due: minutes(-30) }),
      ],
      items: [item('a', word('candid')), item('b', word('diligent')), item('c', word('frugal'))],
    });

    // One card of a sibling group per session.
    expect(await route('Card 1 of 2')).toBeTruthy();
    await recognize('candid', '2');
    await recognize('frugal', '2');

    expect(await screen.findByRole('heading', { name: 'Session done.' })).toBeTruthy();
    // b is still due, but it is a's sibling.
    expect(screen.queryByRole('button', { name: 'Practise more' })).toBeNull();
  });
});

describe('Practice: building the session', () => {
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

    expect(await route('Card 1 of 2')).toBeTruthy();
    expect(newCardsStream).toHaveBeenCalledWith(STORE, 't1');
    expect(vi.mocked(readItems).mock.calls[0]?.[1]).toEqual(['a', 'n']);
  });

  it('reads more pages of new cards while siblings fill them', async () => {
    const sibling = (id: string) => practiceCard(id, { fresh: true, siblingKey: 'g' });
    const first = [sibling('n1'), sibling('n2')];
    const second = [sibling('n3'), sibling('n4')];
    vi.mocked(newCardsAfter)
      .mockResolvedValueOnce(second)
      .mockResolvedValueOnce([practiceCard('n5', { fresh: true })]);
    setup({
      fresh: first,
      items: ['n1', 'n2', 'n3', 'n4', 'n5'].map((id) => item(id, word(`term ${id}`))),
    });

    expect(await route('Card 1 of 2')).toBeTruthy();
    expect(vi.mocked(newCardsAfter).mock.calls).toEqual([
      [STORE, first[1], { topicId: undefined, limit: 2 }],
      [STORE, second[1], { topicId: undefined, limit: 2 }],
    ]);
    expect(vi.mocked(readItems).mock.calls[0]?.[1]).toEqual(['n1', 'n5']);
  });

  it('practises ahead with the cards not due yet', async () => {
    vi.mocked(cardsAhead).mockResolvedValue([practiceCard('x', { due: minutes(60) })]);
    setup({ path: '/practice?ahead=1', items: [item('x', word('candid'))] });

    expect(await findShown('candid')).toBeTruthy();
    expect(cardsAhead).toHaveBeenCalledWith(STORE, NOW, { topicId: undefined });
  });
});

describe('Practice: states', () => {
  it('shows a skeleton while loading, then says when nothing is left to practise', async () => {
    const { promise, settle } = deferred<void>();
    const { history } = setup({
      loading: promise,
      due: [practiceCard('a')],
      // Archived on another device: its card is left out.
      items: [item('a', word('candid'), { status: 'archived' })],
    });

    expect(await screen.findByText('Loading')).toBeTruthy();
    expect(document.querySelector('[aria-busy="true"]')).not.toBeNull();

    settle();
    expect(await findShown('Nothing to practise now.')).toBeTruthy();
    expect(announced()).toContain('Nothing to practise now.');
    await userEvent.click(screen.getByRole('link', { name: 'Back to Today' }));
    expect(history.get()).toBe('/');
  });

  it('says when the session could not start, and Try again starts it', async () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
    setup({ due: [practiceCard('a')], items: [item('a', word('candid'))] });
    vi.mocked(readItems).mockRejectedValueOnce(new Error('unavailable'));

    expect(await findShown('Could not start the session.')).toBeTruthy();
    expect(shown('Check your connection and try again.')).toBeTruthy();
    await userEvent.click(button('Try again'));

    expect(await findShown('candid')).toBeTruthy();
    consoleError.mockRestore();
  });
});
