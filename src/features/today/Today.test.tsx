import { createRouter, memoryHistory } from '@solidjs/router';
import { screen, within } from '@testing-library/dom';
import userEvent from '@testing-library/user-event';
import { createMemo, createSignal, flush, Loading } from 'solid-js';
import { beforeAll, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import type { AiClient } from '~/ai/client';
import { type CardsPage, cardsAhead, newCardsStream } from '~/data/cards';
import type { Card, Item, Topic } from '~/data/schemas';
import type { UserStore } from '~/data/store';
import type { Proposal } from '~/domain/content';
import { LEASE_MS, MAX_ATTEMPTS, NEW_DRAFT } from '~/domain/draft';
import { createSchedulers } from '~/domain/scheduler';
import { DEFAULT_SETTINGS, type Settings } from '~/domain/settings';
import { ENGLISH } from '~/domain/topics';
import { AppContext, type AppServices } from '~/features/context';
import { STATUS_PAUSE_MS } from '~/features/item-row';
import type { DevicePrefs } from '~/platform';
import { card, minutes, NOW } from '~/test/cards';
import { VOCAB } from '~/test/content';
import { noCopies, noItems } from '~/test/device';
import { item } from '~/test/items';
import { renderTest } from '~/test/render';
import { noVoice } from '~/test/voice';
import { ToastRegion } from '~/ui';
import { Today } from './Today';

vi.mock('~/data/cards', () => ({
  cardsAhead: vi.fn(),
  newCardsStream: vi.fn(),
  // A small page, so a test can fill it.
  NEW_CARDS_LIMIT: 3,
}));
vi.mock('~/data/items', () => ({ newItemId: () => 'item-1' }));

const schedulers = createSchedulers();
beforeAll(() => schedulers.ready());

const NETWORKING: Topic = { id: 'list-net', name: 'Networking' };
const WORD = { kind: 'vocab', content: VOCAB } as const;
const PROPOSAL: Proposal = { ...WORD, level: 'master' };

/** A page of cards ahead, with no page behind it. */
const pageOf = (...cards: Card[]): CardsPage => ({ cards, next: undefined });

function inboxItem(id: string, draft: Partial<Item['draft']>) {
  return { id, text: id, kind: null, draft: { ...NEW_DRAFT, ...draft } } as Item;
}

interface Start {
  due?: Card[];
  fresh?: Card[];
  /** The topics the learner added; English is always there. */
  topics?: Topic[];
  settings?: Settings;
  /** The items this device keeps from earlier sessions, by default none. */
  kept?: Item[];
  /** The card waits for this, as it waits for the scheduler to load. */
  loading?: Promise<void>;
}

function setup(start: Start = {}) {
  const [due] = createSignal(start.due ?? []);
  const [fresh] = createSignal(start.fresh ?? []);
  const [settings, setSettings] = createSignal(start.settings ?? DEFAULT_SETTINGS);
  const [inbox, setInbox] = createSignal<Item[]>([]);
  const [online, setOnline] = createSignal(true);
  const save = vi.fn<AppServices['save']>(async () => true);
  const prepare = vi.fn(async (_itemIds: readonly string[]) => {});
  const kept = new Map(start.kept?.map((entry) => [entry.id, entry]));
  const [added, setTopics] = createSignal(start.topics ?? []);
  const history = memoryHistory('/');
  const Router = createRouter({
    history,
    routes: [
      { path: '/', component: Today },
      { path: '/practice', component: () => <p>Practice screen</p> },
    ],
  });
  renderTest(() => {
    const loaded = createMemo(async () => {
      await start.loading;
      return schedulers;
    });
    const app: AppServices = {
      account: () => ({ uid: 'u1', name: 'Kim', email: null, photoUrl: null }),
      store: {} as UserStore,
      copies: noCopies(),
      now: () => NOW,
      clock: () => NOW,
      online,
      prefs: {} as DevicePrefs,
      ai: {} as AiClient,
      voice: noVoice,
      settings,
      showTheme: () => {},
      save,
      topics: () => [ENGLISH, ...added()],
      inbox,
      practice: {
        due,
        fresh,
        items: { ...noItems(), kept: async () => kept, prepare },
        schedulers: loaded,
      },
      synced: () => true,
      whenSynced: () => true,
      keeps: () => true,
      signOut: async () => {},
    };
    return (
      <AppContext value={app}>
        <Router>{(route) => <Loading>{route.children}</Loading>}</Router>
        <ToastRegion />
      </AppContext>
    );
  });
  return { history, save, prepare, setSettings, setInbox, setOnline, setTopics };
}

const FIELD = { name: 'Add a word, phrase or question' };
const field = () => screen.getByRole('textbox', FIELD);
const findField = () => screen.findByRole('textbox', FIELD);
const press = (key: string, target: EventTarget = document.body, code = '') =>
  target.dispatchEvent(
    new KeyboardEvent('keydown', { key, code, bubbles: true, cancelable: true }),
  );
const start = () => screen.queryByRole('button', { name: 'Start practice' });
/** The numbers under the topics, as "Due 2" and "New 1". */
const counts = () =>
  [...document.querySelectorAll('dl > div')].map(
    (count) =>
      `${count.querySelector('dt')?.textContent} ${count.querySelector('dd')?.textContent}`,
  );
/** The labels, before their numbers are known. */
const LOADING = ['Due ', 'New '];

beforeEach(() => {
  vi.mocked(cardsAhead).mockResolvedValue(pageOf());
  vi.mocked(newCardsStream).mockReturnValue((next) => {
    next([]);
    return () => {};
  });
});

describe('Today: the session card', () => {
  it('reads the cards that come first ahead, now and later, for practice to open at once', async () => {
    const due = [card('a'), card('b', { due: minutes(60) }), card('c', { due: minutes(90) })];
    const { prepare } = setup({ due, fresh: [card('n', { fresh: true })] });
    await vi.waitFor(() => expect(prepare).toHaveBeenLastCalledWith(['a', 'n', 'b', 'c']));
  });

  it('shows what waits, and Enter or S starts practice, not while typing', async () => {
    const { history } = setup({ due: [card('a'), card('b')], fresh: [card('n', { fresh: true })] });

    await vi.waitFor(() => expect(start()).not.toBeNull());
    expect(counts()).toEqual(['Due 2', 'New 1']);

    press('s', field());
    press('Enter', field());
    expect(history.get()).toBe('/');

    press('S');
    await vi.waitFor(() => expect(history.get()).toBe('/practice'));
  });

  it('S starts practice on a non-Latin layout too', async () => {
    const { history } = setup({ due: [card('a')] });
    await vi.waitFor(() => expect(start()).not.toBeNull());

    // A Russian layout: the S key types ы.
    press('ы', document.body, 'KeyS');
    await vi.waitFor(() => expect(history.get()).toBe('/practice'));
  });

  it('ignores a key press while the cards are still loading', async () => {
    const failures: unknown[] = [];
    const onError = (event: ErrorEvent) => failures.push(event.error);
    window.addEventListener('error', onError);
    let finish = () => {};
    const loading = new Promise<void>((resolve) => {
      finish = resolve;
    });
    const { history } = setup({ due: [card('a')], loading });

    press('s');
    finish();
    await vi.waitFor(() => expect(start()).not.toBeNull());
    window.removeEventListener('error', onError);
    expect(failures).toEqual([]);
    expect(history.get()).toBe('/');

    press('s');
    await vi.waitFor(() => expect(history.get()).toBe('/practice'));
  });

  it('counts one card of a sibling group, and says when more new cards wait than it lists', async () => {
    setup({
      due: [card('a', { siblingKey: 'g' }), card('b', { siblingKey: 'g' })],
      fresh: ['n1', 'n2', 'n3'].map((id) => card(id, { fresh: true })),
    });

    await vi.waitFor(() => expect(counts()).toEqual(['Due 1', 'New 3+']));
  });

  it('starts practice at any time, also when no card is due or new', async () => {
    vi.mocked(cardsAhead).mockImplementation(async (_store, _now, options) =>
      options?.topicId === NETWORKING.id
        ? pageOf()
        : pageOf(card('later', { due: minutes(60 * 24) })),
    );
    const { history } = setup({ topics: [NETWORKING] });

    await vi.waitFor(() => expect(start()).not.toBeNull());
    expect(counts()).toEqual(['Due 0', 'New 0']);

    // A topic without a card is the one thing that cannot be practised.
    await userEvent.click(screen.getByRole('button', { name: 'Networking' }));
    expect(await screen.findByText('No cards in this topic yet.')).toBeTruthy();
    expect(start()).toBeNull();
    expect(vi.mocked(cardsAhead)).toHaveBeenLastCalledWith(expect.anything(), NOW, {
      topicId: NETWORKING.id,
      max: 1,
    });
    press('s');
    expect(history.get()).toBe('/');

    await userEvent.click(screen.getByRole('button', { name: 'English' }));
    await userEvent.click(await screen.findByRole('button', { name: 'Start practice' }));
    await vi.waitFor(() => expect(history.get()).toBe('/practice?topic=english'));
  });

  it('offers topics only when there are several, and goes back to all when one is deleted', async () => {
    const inEnglish = card('a', { topicIds: [ENGLISH.id] });
    const { setTopics } = setup({ due: [inEnglish, card('b')], topics: [NETWORKING] });
    await vi.waitFor(() => expect(counts()).toEqual(['Due 2', 'New 0']));
    await userEvent.click(screen.getByRole('button', { name: 'English' }));
    expect(counts()).toEqual(['Due 1', 'New 0']);

    // Deleted on another device: with English alone there is nothing to choose, or to undo.
    setTopics([]);
    flush();
    await vi.waitFor(() => expect(counts()).toEqual(['Due 2', 'New 0']));
    expect(screen.queryByRole('group', { name: 'Topic' })).toBeNull();
  });

  it('leaves the rest of the screen usable while it looks for a card to practise', async () => {
    let answer: (page: CardsPage) => void = () => {};
    vi.mocked(cardsAhead).mockReturnValue(
      new Promise((resolve) => {
        answer = resolve;
      }),
    );
    const { history } = setup();

    await userEvent.type(await findField(), 'ubiquitous');
    expect(screen.getByRole('button', { name: 'Save' })).toHaveProperty('disabled', false);
    expect(start()).toBeNull();
    press('s');
    expect(history.get()).toBe('/');

    answer(pageOf(card('later', { due: minutes(60 * 24) })));
    await vi.waitFor(() => expect(start()).not.toBeNull());
    expect(field()).toHaveProperty('value', 'ubiquitous');
  });

  it('marks a chosen topic at once, and S practises it while its cards still load', async () => {
    const { history } = setup({ due: [card('a')], topics: [NETWORKING] });
    await vi.waitFor(() => expect(counts()).toEqual(['Due 1', 'New 0']));

    // Whether the topic has a card takes a moment.
    vi.mocked(cardsAhead).mockReturnValue(new Promise(() => {}));
    const chip = screen.getByRole('button', { name: 'Networking' });
    await userEvent.click(chip);
    expect(chip.getAttribute('aria-pressed')).toBe('true');
    // Never the numbers of the topic before.
    expect(counts()).toEqual(LOADING);
    press('s');
    await vi.waitFor(() => expect(history.get()).toBe('/practice?topic=list-net'));
  });

  it('starts practice when the one card it read is damaged, as others may follow', async () => {
    vi.mocked(cardsAhead).mockResolvedValue({ cards: [], next: async () => pageOf() });
    setup();

    await vi.waitFor(() => expect(start()).not.toBeNull());
  });

  it('never says there are no cards when it could not look for one', async () => {
    vi.mocked(cardsAhead).mockRejectedValue(new Error('unavailable'));
    setup();

    await vi.waitFor(() => expect(start()).not.toBeNull());
    expect(counts()).toEqual(['Due 0', 'New 0']);
  });

  it('never holds back the returning connection while it looks for a card', async () => {
    const { prepare, setOnline } = setup();
    await screen.findByText('No cards yet.');
    setOnline(false);
    flush();
    prepare.mockClear();

    // An async memo that read the connection would keep the app offline until it answers.
    vi.mocked(cardsAhead).mockReturnValue(new Promise(() => {}));
    setOnline(true);
    await vi.waitFor(() => expect(prepare).toHaveBeenCalledOnce());
    expect(screen.getByText('No cards yet.')).toBeTruthy();
  });

  it('reads no card to know whether practice can start while one is listed', async () => {
    setup({ due: [card('a')] });

    await vi.waitFor(() => expect(start()).not.toBeNull());
    expect(cardsAhead).not.toHaveBeenCalled();
  });

  it('waits for no answer when this device keeps an item of the topic', async () => {
    vi.mocked(cardsAhead).mockReturnValue(new Promise(() => {}));
    const { history } = setup({ kept: [item('a', WORD)], topics: [NETWORKING] });
    await vi.waitFor(() => expect(start()).not.toBeNull());
    await userEvent.click(screen.getByRole('button', { name: 'English' }));
    await vi.waitFor(() => expect(start()).not.toBeNull());

    // The word is English, so only the server knows about Networking.
    await userEvent.click(screen.getByRole('button', { name: 'Networking' }));
    await vi.waitFor(() => expect(counts()).toEqual(LOADING));
    press('s');
    expect(history.get()).toBe('/');
  });

  it('takes the server’s word over an item kept here, whose cards may be archived', async () => {
    let answer: (page: CardsPage) => void = () => {};
    vi.mocked(cardsAhead).mockReturnValue(
      new Promise((resolve) => {
        answer = resolve;
      }),
    );
    setup({ kept: [item('a', WORD)] });
    await vi.waitFor(() => expect(start()).not.toBeNull());

    answer(pageOf());
    expect(await screen.findByText('No cards yet.')).toBeTruthy();
    expect(start()).toBeNull();
  });

  it('counts the new cards of a topic it knows until the topic’s own list arrives', async () => {
    let answer = (_cards: Card[]) => {};
    vi.mocked(newCardsStream).mockReturnValue((next) => {
      answer = next;
      return () => {};
    });
    const mine = { fresh: true, topicIds: [NETWORKING.id] };
    setup({ topics: [NETWORKING], fresh: [card('n1', mine), card('n2', { fresh: true })] });
    await userEvent.click(await screen.findByRole('button', { name: 'Networking' }));
    await vi.waitFor(() => expect(counts()).toEqual(['Due 0', 'New 1']));

    answer([card('n1', mine), card('n3', mine)]);
    await vi.waitFor(() => expect(counts()).toEqual(['Due 0', 'New 2']));
  });

  it('waits for that list when the learner has more new cards than it knows', async () => {
    let answer = (_cards: Card[]) => {};
    vi.mocked(newCardsStream).mockReturnValue((next) => {
      answer = next;
      return () => {};
    });
    const fresh = ['n1', 'n2', 'n3'].map((id) => card(id, { fresh: true }));
    setup({ topics: [NETWORKING], fresh });
    await userEvent.click(await screen.findByRole('button', { name: 'Networking' }));
    await vi.waitFor(() => expect(counts()).toEqual(LOADING));
    // It may have cards that are newer than those.
    expect(screen.queryByText('No cards in this topic yet.')).toBeNull();

    answer([card('n4', { fresh: true, topicIds: [NETWORKING.id] })]);
    await vi.waitFor(() => expect(counts()).toEqual(['Due 0', 'New 1']));
  });

  it('says why there is nothing to practise, with a way on', async () => {
    const off = { ...DEFAULT_SETTINGS, session: { newCards: 0 as const } };
    const { setSettings } = setup({ fresh: [card('n', { fresh: true })], settings: off });

    expect(await screen.findByText('New cards are off.')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Open Settings' }).getAttribute('href')).toBe(
      '/settings',
    );
    press('s');
    expect(screen.queryByText('Practice screen')).toBeNull();

    setSettings(DEFAULT_SETTINGS);
    await vi.waitFor(() => expect(counts()).toEqual(['Due 0', 'New 1']));
  });

  it('starts a first-time learner with a next step', async () => {
    setup();
    expect(await screen.findByText('No cards yet.')).toBeTruthy();
    expect(
      screen.getByText('Capture something to learn, then approve its card in the Inbox.'),
    ).toBeTruthy();
  });
});

describe('Today: quick capture', () => {
  const capture = { text: 'take for granted', source: 'text' };

  it('saves at once, keeps focus in the field, and Undo removes the item', async () => {
    const { save } = setup();
    const user = userEvent.setup();

    await user.type(await findField(), 'take for granted');
    await user.click(screen.getByRole('button', { name: 'Save' }));

    expect(save).toHaveBeenCalledWith({ kind: 'capture', itemId: 'item-1', capture });
    expect(screen.getByText('Saved. The AI is drafting the card.')).toBeTruthy();
    expect(document.activeElement).toBe(field());
    expect((field() as HTMLInputElement).value).toBe('');

    await user.click(screen.getByRole('button', { name: 'Undo' }));
    expect(save).toHaveBeenLastCalledWith({ kind: 'uncapture', itemId: 'item-1' });
  });

  it('saves without a connection, and says where', async () => {
    const { save, setOnline } = setup();
    const user = userEvent.setup();
    setOnline(false);
    flush();

    await user.type(await findField(), 'take for granted{Enter}');
    expect(save).toHaveBeenCalledWith({ kind: 'capture', itemId: 'item-1', capture });
    expect(screen.getByText('Saved on this device.')).toBeTruthy();
  });

  it('saves nothing from an empty field', async () => {
    const { save } = setup();
    const user = userEvent.setup();
    await user.type(await findField(), '  {Enter}');
    expect(save).not.toHaveBeenCalled();
    expect((screen.getByRole('button', { name: 'Save' }) as HTMLButtonElement).disabled).toBe(true);
  });
});

describe('Today: the Inbox', () => {
  const rows = () =>
    within(screen.getByRole('region', { name: 'Inbox' }))
      .getAllByRole('listitem')
      .map((row) => row.textContent);

  it('shows the first items with their state, and how many are ready', async () => {
    const { setInbox } = setup();
    const abandoned = {
      state: 'generating' as const,
      attempts: MAX_ATTEMPTS,
      leaseUntil: new Date(NOW.getTime() - LEASE_MS),
    };
    expect(screen.queryByRole('region', { name: 'Inbox' })).toBeNull();
    setInbox([
      inboxItem('a', { state: 'pending' }),
      inboxItem('b', abandoned),
      inboxItem('c', { state: 'ready', proposal: PROPOSAL }),
      inboxItem('d', { state: 'ready', proposal: PROPOSAL }),
      inboxItem('e', { state: 'ready', proposal: PROPOSAL }),
      // Stored, but it could not be read: the row says that it failed.
      inboxItem('f', { state: 'ready' }),
    ]);

    const inbox = await screen.findByRole('region', { name: 'Inbox' });
    // All that are ready count, also the one that is not shown.
    expect(within(inbox).getByText('3 ready')).toBeTruthy();
    expect(rows()).toHaveLength(4);
    expect(rows()[0]).toContain('Writing the card');
    // The abandoned draft failed: it is not being written.
    expect(rows()[1]).toContain('The AI could not write this card.');
    expect(rows()[2]).toBe('Word or phrasecsinchkov · дотошный');
    expect(within(inbox).getByRole('link', { name: /^a/ }).getAttribute('href')).toBe('/inbox/a');
    expect(within(inbox).getByRole('link', { name: 'Open Inbox' }).getAttribute('href')).toBe(
      '/inbox',
    );
  });

  it('says for screen readers how many cards are being written', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    onTestFinished(() => {
      vi.useRealTimers();
    });
    const { setInbox } = setup();
    await findField();
    setInbox([
      inboxItem('a', { state: 'pending' }),
      inboxItem('b', { state: 'ready', proposal: PROPOSAL }),
    ]);

    const inbox = await screen.findByRole('region', { name: 'Inbox' });
    await vi.advanceTimersByTimeAsync(STATUS_PAUSE_MS);
    flush();
    expect(within(inbox).getByRole('status').textContent).toBe('1 card being written');
  });
});
