import { createRouter, memoryHistory } from '@solidjs/router';
import { screen } from '@testing-library/dom';
import userEvent from '@testing-library/user-event';
import { createMemo, createSignal, flush, Loading } from 'solid-js';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AiClient } from '~/ai/client';
import { cardsAhead, newCardsStream } from '~/data/cards';
import { captureItem, removeItem } from '~/data/items';
import type { Card, Item, Topic } from '~/data/schemas';
import type { UserStore } from '~/data/store';
import { LEASE_MS, MAX_ATTEMPTS, NEW_DRAFT } from '~/domain/draft';
import { createSchedulers } from '~/domain/scheduler';
import { DEFAULT_SETTINGS, type Settings } from '~/domain/settings';
import { AppContext, type AppServices } from '~/features/context';
import type { DevicePrefs } from '~/platform';
import { card, minutes, NOW } from '~/test/cards';
import { renderTest } from '~/test/render';
import { ToastRegion } from '~/ui';
import { Today } from './Today';

vi.mock('~/data/cards', () => ({ cardsAhead: vi.fn(), newCardsStream: vi.fn() }));
vi.mock('~/data/items', () => ({ captureItem: vi.fn(), removeItem: vi.fn() }));

const schedulers = createSchedulers();
beforeAll(() => schedulers.ready());

function inboxItem(id: string, draft: Partial<Item['draft']>) {
  return { id, text: id, draft: { ...NEW_DRAFT, ...draft } } as Item;
}

interface Start {
  due?: Card[];
  fresh?: Card[];
  topics?: Topic[];
  settings?: Settings;
  /** The plan waits for this, as it waits for the scheduler to load. */
  loading?: Promise<void>;
}

function setup(start: Start = {}) {
  const [due] = createSignal(start.due ?? []);
  const [fresh] = createSignal(start.fresh ?? []);
  const [settings, setSettings] = createSignal(start.settings ?? DEFAULT_SETTINGS);
  const [inbox, setInbox] = createSignal<Item[]>([]);
  const [online, setOnline] = createSignal(true);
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
      now: () => NOW,
      clock: () => NOW,
      online,
      prefs: {} as DevicePrefs,
      ai: {} as AiClient,
      settings,
      showTheme: () => {},
      topics: () => start.topics ?? [],
      inbox,
      practice: {
        due,
        fresh,
        estimate: () => () => 30,
        refreshEstimate: () => {},
        schedulers: loaded,
      },
      synced: () => true,
      signOut: async () => {},
    };
    return (
      <AppContext value={app}>
        <Router>{(route) => <Loading>{route.children}</Loading>}</Router>
        <ToastRegion />
      </AppContext>
    );
  });
  return { history, setSettings, setInbox, setOnline };
}

const FIELD = { name: 'Add a word, phrase or question' };
const field = () => screen.getByRole('textbox', FIELD);
const findField = () => screen.findByRole('textbox', FIELD);
const press = (key: string, target: EventTarget = document.body, code = '') =>
  target.dispatchEvent(
    new KeyboardEvent('keydown', { key, code, bubbles: true, cancelable: true }),
  );

beforeEach(() => {
  vi.mocked(cardsAhead).mockResolvedValue([]);
  vi.mocked(newCardsStream).mockReturnValue((next) => {
    next([]);
    return () => {};
  });
});

describe('Today: the session card', () => {
  it('shows the session size and mix, and Enter or S starts it, not while typing', async () => {
    const { history } = setup({ due: [card('a'), card('b')], fresh: [card('n', { fresh: true })] });

    expect(await screen.findByText('3 cards · about 2 min')).toBeTruthy();
    expect(screen.getByText('2 to review, 1 new')).toBeTruthy();

    press('s', field());
    press('Enter', field());
    expect(history.get()).toBe('/');

    press('S');
    await vi.waitFor(() => expect(history.get()).toBe('/practice'));
  });

  it('S starts the session on a non-Latin layout too', async () => {
    const { history } = setup({ due: [card('a')] });
    expect(await screen.findByText('1 card · about 1 min')).toBeTruthy();

    // A Russian layout: the S key types ы.
    press('ы', document.body, 'KeyS');
    await vi.waitFor(() => expect(history.get()).toBe('/practice'));
  });

  it('ignores a key press while the plan is still loading', async () => {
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
    expect(await screen.findByText('1 card · about 1 min')).toBeTruthy();
    window.removeEventListener('error', onError);
    expect(failures).toEqual([]);
    expect(history.get()).toBe('/');

    press('s');
    await vi.waitFor(() => expect(history.get()).toBe('/practice'));
  });

  it('offers Practise ahead only for the chosen topic', async () => {
    const topics = [
      { id: 't1', name: 'Phrasal verbs', createdAt: NOW },
      { id: 't2', name: 'Networking', createdAt: NOW },
    ];
    vi.mocked(cardsAhead).mockImplementation(async (_store, _now, options) =>
      options?.topicId === 't2' ? [] : [card('later', { due: minutes(60 * 24) })],
    );
    setup({ topics });

    expect(await screen.findByText('Nothing is due.')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Practise ahead' }).getAttribute('href')).toBe(
      '/practice?ahead=1',
    );

    await userEvent.click(screen.getByRole('button', { name: 'Networking' }));
    expect(await screen.findByText('No cards in this topic yet.')).toBeTruthy();
    expect(screen.queryByRole('link', { name: 'Practise ahead' })).toBeNull();
    expect(vi.mocked(cardsAhead)).toHaveBeenLastCalledWith(expect.anything(), NOW, {
      topicId: 't2',
      max: 1,
    });

    await userEvent.click(screen.getByRole('button', { name: 'Phrasal verbs' }));
    expect((await screen.findByRole('link', { name: 'Practise ahead' })).getAttribute('href')).toBe(
      '/practice?topic=t1&ahead=1',
    );
  });

  it('explains an empty session: no cards yet, or new cards turned off', async () => {
    const off = {
      ...DEFAULT_SETTINGS,
      session: { ...DEFAULT_SETTINGS.session, newCards: 0 as const },
    };
    const { setSettings } = setup({ fresh: [card('n', { fresh: true })], settings: off });

    expect(
      await screen.findByText('New cards are turned off. You can turn them on in Settings.'),
    ).toBeTruthy();
    press('s');
    expect(screen.queryByText('Practice screen')).toBeNull();

    setSettings(DEFAULT_SETTINGS);
    expect(await screen.findByText('1 card · about 1 min')).toBeTruthy();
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
  it('saves, keeps focus in the field, and Undo removes the item', async () => {
    vi.mocked(captureItem).mockResolvedValue('item-1');
    vi.mocked(removeItem).mockResolvedValue();
    setup();
    const user = userEvent.setup();

    await user.type(await findField(), 'take for granted');
    await user.click(screen.getByRole('button', { name: 'Save' }));

    expect(await screen.findByText('Saved. The AI is drafting the card.')).toBeTruthy();
    expect(vi.mocked(captureItem)).toHaveBeenCalledWith(
      expect.anything(),
      { text: 'take for granted', source: 'text' },
      NOW,
    );
    await vi.waitFor(() => expect(document.activeElement).toBe(field()));
    expect((field() as HTMLInputElement).value).toBe('');

    await user.click(screen.getByRole('button', { name: 'Undo' }));
    expect(vi.mocked(removeItem)).toHaveBeenCalledWith(expect.anything(), 'item-1');
  });

  it('keeps words typed while the save was on its way', async () => {
    let finish = (_id: string) => {};
    vi.mocked(captureItem).mockImplementation(
      () =>
        new Promise((resolve) => {
          finish = resolve;
        }),
    );
    setup();
    const user = userEvent.setup();

    await user.type(await findField(), 'first{Enter}');
    await user.type(field(), ' second');
    finish('item-1');

    await screen.findByText('Saved. The AI is drafting the card.');
    expect((field() as HTMLInputElement).value).toBe('first second');
  });

  it('says why saving waits while offline', async () => {
    const { setOnline } = setup();
    setOnline(false);
    flush();

    expect(await screen.findByText('No connection. Saving needs the internet.')).toBeTruthy();
    expect((screen.getByRole('button', { name: 'Save' }) as HTMLButtonElement).disabled).toBe(true);
  });
});

describe('Today: the Inbox row', () => {
  it('counts cards ready to check apart from drafts being written', async () => {
    const { setInbox } = setup();
    const abandoned = {
      state: 'generating' as const,
      attempts: MAX_ATTEMPTS,
      leaseUntil: new Date(NOW.getTime() - LEASE_MS),
    };
    setInbox([
      inboxItem('a', { state: 'ready' }),
      inboxItem('b', { state: 'ready' }),
      inboxItem('c', { state: 'pending' }),
      inboxItem('d', abandoned),
    ]);

    const row = await screen.findByRole('link', { name: /2 cards ready to check/ });
    expect(row.getAttribute('href')).toBe('/inbox');
    // The abandoned draft failed: it is not being written.
    expect(row.textContent).toContain('1 being written');
  });
});
