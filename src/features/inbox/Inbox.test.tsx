import { createRouter, memoryHistory } from '@solidjs/router';
import { fireEvent, screen, within } from '@testing-library/dom';
import userEvent from '@testing-library/user-event';
import { createMemo, createSignal, flush, Loading } from 'solid-js';
import { beforeAll, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import { type AiClient, AiError } from '~/ai/client';
import {
  approveItem,
  captureRelated,
  DraftChangedError,
  discardItem,
  editCapture,
  NotInInboxError,
  newItemId,
  redraft,
  restoreItem,
  setKind,
  splitItem,
} from '~/data/items';
import type { Item, Topic } from '~/data/schemas';
import type { UserStore } from '~/data/store';
import type { Proposal } from '~/domain/content';
import { type Draft, LEASE_MS, MAX_ATTEMPTS, NEW_DRAFT } from '~/domain/draft';
import { createSchedulers } from '~/domain/scheduler';
import { DEFAULT_SETTINGS } from '~/domain/settings';
import { AppContext, type AppServices } from '~/features/context';
import type { DevicePrefs } from '~/platform';
import { minutes, NOW } from '~/test/cards';
import { QUESTION, VOCAB } from '~/test/content';
import { renderTest } from '~/test/render';
import { ToastRegion } from '~/ui';
import { Inbox, STATUS_PAUSE_MS } from './Inbox';
import { InboxItem } from './InboxItem';

vi.mock('~/data/items', async (original) => ({
  // The real error classes: the screen tells them apart.
  ...(await original<typeof import('~/data/items')>()),
  approveItem: vi.fn(),
  captureRelated: vi.fn(),
  discardItem: vi.fn(),
  editCapture: vi.fn(),
  newItemId: vi.fn(),
  redraft: vi.fn(),
  restoreItem: vi.fn(),
  setKind: vi.fn(),
  splitItem: vi.fn(),
}));

const schedulers = createSchedulers();
beforeAll(() => schedulers.ready());

const STORE = {} as UserStore;
/** The AI calls this screen makes; each test says what they return. */
const AI = { ask: vi.fn<AiClient['ask']>(), refine: vi.fn<AiClient['refine']>() };
const TOPICS: Topic[] = [{ id: 't-work', name: 'Work', createdAt: NOW }];

const PROPOSAL: Proposal = { kind: 'vocab', content: VOCAB, level: 'master', topics: ['Words'] };

/** An Inbox item; `age` minutes old, so a list of them is newest first. */
function item(id: string, draft: Partial<Draft> = {}, change: Partial<Item> = {}): Item {
  return {
    id,
    kind: null,
    lang: 'en',
    text: `text of ${id}`,
    source: 'text',
    context: {},
    topicIds: [],
    status: 'inbox',
    draft: { ...NEW_DRAFT, ...draft },
    content: null,
    contentVersion: 1,
    level: null,
    parentId: null,
    siblingKey: id,
    createdAt: NOW,
    updatedAt: NOW,
    approvedAt: null,
    ...change,
  } as Item;
}

const ready = (id: string, change: Partial<Item> = {}, proposal: Proposal = PROPOSAL) =>
  item(id, { state: 'ready', revision: 3, proposal }, change);

interface Start {
  inbox?: Item[];
  path?: string;
  topics?: Topic[];
  /** The Inbox listener waits for this before its first snapshot. */
  loading?: Promise<void>;
}

function setup(start: Start = {}) {
  const [inbox, setInbox] = createSignal<Item[]>(start.inbox ?? []);
  const [online, setOnline] = createSignal(true);
  const history = memoryHistory(start.path ?? '/inbox');
  const Router = createRouter({
    history,
    routes: [
      { path: '/inbox', component: Inbox },
      { path: '/inbox/:id', component: InboxItem },
    ],
  });
  renderTest(() => {
    const loaded = createMemo(async () => {
      const items = inbox();
      await start.loading;
      return items;
    });
    const app: AppServices = {
      account: () => ({ uid: 'u1', name: 'Kim', email: null, photoUrl: null }),
      store: STORE,
      now: () => NOW,
      clock: () => NOW,
      online,
      prefs: {
        voices: () => ({ us: undefined, uk: undefined }),
        setVoice: () => {},
      } as DevicePrefs,
      ai: AI as unknown as AiClient,
      settings: () => DEFAULT_SETTINGS,
      topics: () => start.topics ?? TOPICS,
      inbox: start.loading ? loaded : inbox,
      practice: {
        due: () => [],
        fresh: () => [],
        schedulers: () => schedulers,
      },
      signOut: async () => {},
      showTheme: () => {},
    };
    return (
      <AppContext value={app}>
        <Router>{(route) => <Loading>{route.children}</Loading>}</Router>
        <ToastRegion />
      </AppContext>
    );
  });
  /** Sends a new Inbox snapshot, as the listener does. */
  const snapshot = (items: Item[]) => {
    setInbox(items);
    flush();
  };
  return { history, snapshot, setOnline };
}

/** A promise the test settles itself, to look at the screen while a write runs. */
function deferred() {
  let settle = () => {};
  let fail = (_error: unknown) => {};
  const promise = new Promise<void>((resolve, reject) => {
    settle = resolve;
    fail = reject;
  });
  return { promise, settle, fail };
}

const approveButton = () => screen.findByRole('button', { name: 'Approve' });
/** Text on screen, not its copy in the screen reader's live region. */
const findShown = (text: string) =>
  screen.findByText(text, { ignore: '.visually-hidden, .visually-hidden *, script, style' });
const pressKey = (key: string, init: KeyboardEventInit = {}, target: EventTarget = document.body) =>
  target.dispatchEvent(
    new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...init }),
  );

async function openMenu() {
  await userEvent.click(await screen.findByRole('button', { name: 'More actions' }));
  return screen.findByRole('menu');
}

/** Adds a topic through the New topic sheet, typing `typed` into its field. */
async function addTopic(typed: string) {
  await userEvent.click(screen.getByRole('button', { name: 'New topic' }));
  const sheet = await screen.findByRole('dialog', { name: 'New topic' });
  const name = within(sheet).getByRole('textbox', { name: 'Name' });
  // The sheet opens in its field, not on Close.
  await vi.waitFor(() => expect(document.activeElement).toBe(name));
  await userEvent.keyboard(`${typed}{Enter}`);
  await vi.waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
}

const pressed = (topic: string) =>
  screen.getByRole('button', { name: topic }).getAttribute('aria-pressed');

/** What the screen's hidden live region says, apart from what is on screen anyway. */
const announced = () =>
  Array.from(document.querySelectorAll('.visually-hidden[role="status"]'))
    .map((region) => region.textContent ?? '')
    .filter((text) => text !== '');

/**
 * Browsers move focus to the page when the focused control turns disabled (the focus fixup
 * rule); jsdom keeps it there. This does what the browser does, for the rest of the test.
 */
function blurWhenDisabled() {
  const observer = new MutationObserver(() => {
    const active = document.activeElement;
    if (active instanceof HTMLElement && active.matches(':disabled')) active.blur();
  });
  observer.observe(document.body, {
    attributes: true,
    attributeFilter: ['disabled'],
    subtree: true,
  });
  onTestFinished(() => observer.disconnect());
}

/** The message a field or a list's message says, as a screen reader hears it there. */
function messageAt(element: Element | null): string | undefined {
  if (element?.hasAttribute('data-issue')) return element.textContent ?? undefined;
  return (element?.getAttribute('aria-describedby') ?? '')
    .split(' ')
    .map((id) => document.getElementById(id)?.textContent ?? '')
    .join('');
}

const backToInboxFocused = () =>
  vi.waitFor(() =>
    expect(document.activeElement).toBe(screen.getByRole('link', { name: 'Back to Inbox' })),
  );

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(approveItem).mockResolvedValue();
  vi.mocked(captureRelated).mockResolvedValue();
  let ids = 0;
  vi.mocked(newItemId).mockImplementation(() => `new-${++ids}`);
  vi.mocked(discardItem).mockResolvedValue();
  vi.mocked(editCapture).mockResolvedValue();
  vi.mocked(redraft).mockResolvedValue();
  vi.mocked(restoreItem).mockResolvedValue();
  vi.mocked(setKind).mockResolvedValue();
});

describe('Inbox list', () => {
  it('shows a skeleton while the Inbox loads, then says when it is empty', async () => {
    const { promise, settle } = deferred();
    setup({ loading: promise });

    expect(await screen.findByText('Loading')).toBeTruthy();
    expect(document.querySelector('[aria-busy="true"]')).not.toBeNull();

    settle();
    expect(await screen.findByText('Your Inbox is empty.')).toBeTruthy();
    expect(
      screen.getByText('Capture a word or a question, and its card appears here.'),
    ).toBeTruthy();
  });

  it('shows each item with its kind and draft state, and opens it', async () => {
    const abandoned = {
      state: 'generating' as const,
      attempts: MAX_ATTEMPTS,
      leaseUntil: new Date(NOW.getTime() - LEASE_MS),
    };
    const { history } = setup({
      inbox: [
        ready('a'),
        item('b', { state: 'pending' }, { kind: 'question' }),
        item('c', { state: 'failed', error: 'quota', retryAt: minutes(1) }),
        item('d', { state: 'failed', error: 'blocked', retryAt: null }),
        item('e', abandoned),
        // Drafted again: the last draft's kind is not known to be right any more.
        item('f', { state: 'pending', proposal: PROPOSAL }),
      ],
    });

    const rows = within(await screen.findByRole('list', { name: 'Inbox items' })).getAllByRole(
      'listitem',
    );
    expect(rows.map((row) => row.textContent)).toEqual([
      'text of aWord or phraseReady',
      'text of bQuestionWriting the card',
      // In the item screen's words.
      'text of cThe AI is busy.',
      expect.stringContaining('text of dThe AI could not write this card.'),
      expect.stringContaining('text of eThe AI could not write this card.'),
      'text of fWriting the card',
    ]);
    expect(rows[3]?.textContent).toContain('The AI could not write this. Try different words.');
    // A claim abandoned after the last attempt has no reason stored.
    expect(rows[4]?.textContent).toContain('The AI could not answer. Try again later.');

    await userEvent.click(within(rows[0] as HTMLElement).getByRole('link'));
    expect(history.get()).toBe('/inbox/a');
  });

  it('says in one status how many cards are being written, once the number settles', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    onTestFinished(() => {
      vi.useRealTimers();
    });
    const writing = ['a', 'b', 'c'].map((id) => item(id, { state: 'pending' }));
    const { snapshot } = setup({ inbox: [...writing, ready('d')] });
    const status = () => screen.getByRole('status').textContent;
    const settle = async () => {
      await vi.advanceTimersByTimeAsync(STATUS_PAUSE_MS);
      flush();
    };

    const list = await screen.findByRole('list', { name: 'Inbox items' });
    // Each row still shows it; only the list's status is read out.
    expect(within(list).getAllByText('Writing the card')).toHaveLength(3);
    expect(list.querySelectorAll('[role="status"], [aria-live]')).toHaveLength(0);
    await settle();
    expect(status()).toBe('3 cards being written');

    // Drafts that finish one after another are said once, when no more finish for a moment.
    snapshot([ready('a'), ...writing.slice(1), ready('d')]);
    await vi.advanceTimersByTimeAsync(STATUS_PAUSE_MS - 1);
    snapshot([ready('a'), ready('b'), writing[2] as Item, ready('d')]);
    await vi.advanceTimersByTimeAsync(STATUS_PAUSE_MS - 1);
    flush();
    expect(status()).toBe('3 cards being written');
    await settle();
    expect(status()).toBe('1 card being written');

    snapshot([ready('a'), ready('b'), ready('c'), ready('d')]);
    await settle();
    expect(status()).toBe('');
  });

  it('drafts a failed item again with Try again, which waits for a connection', async () => {
    const { setOnline } = setup({ inbox: [item('d', { state: 'failed', error: 'quota' })] });

    await userEvent.click(await screen.findByRole('button', { name: 'Try again' }));
    expect(vi.mocked(redraft)).toHaveBeenCalledWith(STORE, 'd', NOW);

    setOnline(false);
    flush();
    expect((screen.getByRole('button', { name: 'Try again' }) as HTMLButtonElement).disabled).toBe(
      true,
    );
    expect(screen.getByText('No connection. Drafting needs the internet.')).toBeTruthy();
  });
});

describe('Inbox item: reading', () => {
  it('shows the capture, the draft as a card, and the AI’s level and topics chosen', async () => {
    const context = { sentence: 'Her notes were meticulous.', source: 'https://example.com/a' };
    setup({ inbox: [ready('a', { context })], path: '/inbox/a' });

    expect(await screen.findByText('text of a')).toBeTruthy();
    expect(screen.getByText('“Her notes were meticulous.”')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'https://example.com/a' })).toBeTruthy();
    expect(screen.getByRole('heading', { level: 3, name: 'meticulous' })).toBeTruthy();

    expect((screen.getByRole('radio', { name: 'Master' }) as HTMLInputElement).checked).toBe(true);
    expect(
      screen.getByText('Use it yourself. You also practise recalling the word from its meaning.'),
    ).toBeTruthy();
    // The suggested topic is new and pressed; the learner's own topic is offered.
    expect(screen.getByRole('button', { name: 'Words' }).getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByRole('button', { name: 'Work' }).getAttribute('aria-pressed')).toBe('false');
  });

  it('shows the draft being written, and a failed draft with its reason and Try again', async () => {
    const { snapshot } = setup({ inbox: [item('a', { state: 'generating' })], path: '/inbox/a' });

    expect(await screen.findByText('Writing the card')).toBeTruthy();
    expect(((await approveButton()) as HTMLButtonElement).disabled).toBe(true);

    // Waiting for an automatic attempt: Orbit tries again, so no advice to try again later.
    snapshot([item('a', { state: 'failed', error: 'unavailable', retryAt: minutes(5) })]);
    expect(await screen.findByText('The AI is busy.')).toBeTruthy();
    expect(screen.getByText('Orbit tries again within a few minutes.')).toBeTruthy();
    expect(screen.queryByText('The AI is busy. Try again later.')).toBeNull();
    // Advice the learner can act on stays.
    snapshot([item('a', { state: 'failed', error: 'blocked', retryAt: minutes(5) })]);
    expect(await screen.findByText('The AI could not write this.')).toBeTruthy();
    expect(
      screen.getByText('Try different words. Orbit tries again within a few minutes.'),
    ).toBeTruthy();
    snapshot([item('a', { state: 'failed', error: 'network', retryAt: minutes(5) })]);
    expect(await screen.findByText('Could not reach the AI.')).toBeTruthy();
    expect(
      screen.getByText('Check your connection. Orbit tries again within a few minutes.'),
    ).toBeTruthy();

    snapshot([item('a', { state: 'failed', error: 'network', retryAt: null })]);
    expect(await screen.findByText('The AI could not write this card.')).toBeTruthy();
    expect(screen.getByText('Could not reach the AI. Check your connection.')).toBeTruthy();
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(vi.mocked(redraft)).toHaveBeenCalledWith(STORE, 'a', NOW);

    // Try again goes with the failed draft. With no notice to read, focus goes to the heading.
    snapshot([item('a', { state: 'generating' })]);
    expect(await screen.findByText('Writing the card')).toBeTruthy();
    await vi.waitFor(() =>
      expect(document.activeElement).toBe(screen.getByRole('heading', { name: 'Draft' })),
    );
  });

  it('says when the item is not in the Inbox, or was handled on another device', async () => {
    const { snapshot, history } = setup({ inbox: [ready('a')], path: '/inbox/gone' });
    expect(await findShown('This item is no longer in the Inbox.')).toBeTruthy();

    history.set({ value: '/inbox/a' });
    expect(await screen.findByRole('heading', { name: 'meticulous' })).toBeTruthy();
    snapshot([]);

    expect(await findShown('This item was handled on another device.')).toBeTruthy();
    expect(
      screen.getByText('This item was handled on another device.', { selector: '[role="status"]' }),
    ).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Back to Inbox' }).getAttribute('href')).toBe('/inbox');
    expect(screen.queryByRole('button', { name: 'Approve' })).toBeNull();
    // The control that had focus left with the item.
    await backToInboxFocused();
    // The shortcut went with it: the key is left to the page.
    expect(pressKey('Enter', { ctrlKey: true })).toBe(true);
    expect(vi.mocked(approveItem)).not.toHaveBeenCalled();
  });

  it('works offline for reading; approving and changes wait for a connection', async () => {
    const { setOnline } = setup({ inbox: [ready('a')], path: '/inbox/a' });
    await approveButton();
    setOnline(false);
    flush();

    expect(screen.getByRole('heading', { name: 'meticulous' })).toBeTruthy();
    expect(((await approveButton()) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByText('No connection. Approving needs the internet.')).toBeTruthy();
    expect((screen.getByRole('button', { name: 'Edit' }) as HTMLButtonElement).disabled).toBe(true);
    const menu = await openMenu();
    for (const action of within(menu).getAllByRole('menuitem')) {
      expect(action.getAttribute('aria-disabled')).toBe('true');
    }
    pressKey('Enter', { ctrlKey: true });
    expect(vi.mocked(approveItem)).not.toHaveBeenCalled();
  });
});

describe('Inbox item: approving', () => {
  it('approves the draft on screen with the chosen level and topics', async () => {
    setup({ inbox: [ready('a')], path: '/inbox/a' });

    await userEvent.click(await screen.findByRole('radio', { name: 'Recognize' }));
    expect(
      screen.getByText(
        'Understand it when you meet it. You practise from the word to its meaning.',
      ),
    ).toBeTruthy();
    await userEvent.click(screen.getByRole('button', { name: 'Work' }));
    await addTopic('Phrasal  verbs');
    expect(pressed('Phrasal verbs')).toBe('true');

    await userEvent.click(await approveButton());

    // New topics go by name: they are created with the approval, in its transaction.
    expect(vi.mocked(approveItem)).toHaveBeenCalledWith(
      STORE,
      'a',
      {
        approved: { kind: 'vocab', content: VOCAB },
        level: 'recognize',
        topicIds: ['t-work'],
        newTopics: { names: ['Words', 'Phrasal verbs'], known: TOPICS },
        revision: 3,
      },
      DEFAULT_SETTINGS.retention,
      schedulers,
      NOW,
    );
  });

  it('picks the learner’s topic for a name with another apostrophe', async () => {
    const topics = [
      ...TOPICS,
      { id: 't-uz', name: "O'zbek", createdAt: NOW },
      { id: 't-song', name: 'Qoʻshiq', createdAt: NOW },
    ];
    // The AI suggests a topic of theirs, written with another apostrophe.
    const proposal: Proposal = { ...PROPOSAL, topics: ['Words', "qo'shiq"] };
    setup({ inbox: [ready('a', {}, proposal)], path: '/inbox/a', topics });
    await approveButton();
    expect(pressed('Qoʻshiq')).toBe('true');

    await addTopic('o‘zbek');
    expect(screen.getAllByRole('button', { name: /zbek|shiq/i })).toHaveLength(2);
    expect(pressed("O'zbek")).toBe('true');
    await userEvent.click(await approveButton());

    expect(vi.mocked(approveItem)).toHaveBeenCalledWith(
      STORE,
      'a',
      expect.objectContaining({
        topicIds: ['t-song', 't-uz'],
        newTopics: { names: ['Words'], known: topics },
      }),
      DEFAULT_SETTINGS.retention,
      schedulers,
      NOW,
    );
  });

  it('picks the first of the learner’s topics that share a name', async () => {
    const topics = [
      ...TOPICS,
      { id: 't-first', name: 'Travel', createdAt: NOW },
      { id: 't-second', name: 'travel', createdAt: NOW },
    ];
    const proposal: Proposal = { ...PROPOSAL, topics: ['TRAVEL'] };
    setup({ inbox: [ready('a', {}, proposal)], path: '/inbox/a', topics });
    await approveButton();
    // One chip, named as the first, as the topics repository finds it (data/topics.ts).
    expect(screen.getAllByRole('button', { name: /^travel$/i })).toHaveLength(1);
    expect(pressed('Travel')).toBe('true');
    await userEvent.click(await approveButton());

    expect(vi.mocked(approveItem)).toHaveBeenCalledWith(
      STORE,
      'a',
      expect.objectContaining({
        topicIds: ['t-first'],
        newTopics: { names: [], known: topics },
      }),
      DEFAULT_SETTINGS.retention,
      schedulers,
      NOW,
    );
  });

  it('opens the next item after approving, then the list after the last one', async () => {
    const { history, snapshot } = setup({
      inbox: [ready('a'), ready('b'), ready('c')],
      path: '/inbox/b',
    });
    const saving = deferred();
    vi.mocked(approveItem).mockReturnValueOnce(saving.promise);

    await userEvent.click(await approveButton());
    // The listener drops the item before the approval returns: this device handled it.
    snapshot([ready('a'), ready('c')]);
    expect(screen.queryByText('This item was handled on another device.')).toBeNull();
    saving.settle();

    await vi.waitFor(() => expect(history.get()).toBe('/inbox/c'));
    await userEvent.click(await approveButton());
    await vi.waitFor(() => expect(history.get()).toBe('/inbox/a'));
    snapshot([ready('a')]);
    await userEvent.click(await approveButton());
    await vi.waitFor(() => expect(history.get()).toBe('/inbox'));
  });

  it('opens the first item left when the one below went meanwhile; Back skips the approved one', async () => {
    const { history, snapshot } = setup({ inbox: [ready('a'), ready('b'), ready('c')] });
    history.set({ value: '/inbox/b' });
    const saving = deferred();
    vi.mocked(approveItem).mockReturnValueOnce(saving.promise);

    await userEvent.click(await approveButton());
    // Another device handled c, the item below, while this approval ran.
    snapshot([ready('a')]);
    saving.settle();

    await vi.waitFor(() => expect(history.get()).toBe('/inbox/a'));
    history.back();
    expect(history.get()).toBe('/inbox');
  });

  it('leaves the learner on the screen they opened while the approval was saved', async () => {
    const { history, snapshot } = setup({ inbox: [ready('a'), ready('b')], path: '/inbox/a' });
    const saving = deferred();
    vi.mocked(approveItem).mockReturnValueOnce(saving.promise);

    await userEvent.click(await approveButton());
    history.set({ value: '/inbox' });
    await screen.findByRole('list', { name: 'Inbox items' });
    snapshot([ready('b')]);
    saving.settle();
    // Time to go to the next item, if it did.
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(history.get()).toBe('/inbox');
  });

  it('follows a new draft’s suggestions, and keeps the topics the learner typed', async () => {
    const { snapshot } = setup({ inbox: [ready('a')], path: '/inbox/a' });
    await userEvent.click(await screen.findByRole('radio', { name: 'Recognize' }));
    await userEvent.click(screen.getByRole('button', { name: 'Work' }));
    await addTopic('Phrasal verbs');

    // Another device drafted again; the new draft suggests another topic, at Master.
    const next: Proposal = { ...PROPOSAL, topics: ['Adjectives'] };
    snapshot([item('a', { state: 'ready', revision: 4, proposal: next })]);

    expect(
      await findShown('This item changed on another device. Check the new draft.'),
    ).toBeTruthy();
    expect((screen.getByRole('radio', { name: 'Master' }) as HTMLInputElement).checked).toBe(true);
    expect(pressed('Adjectives')).toBe('true');
    expect(pressed('Work')).toBe('false');
    expect(pressed('Phrasal verbs')).toBe('true');
    expect(screen.queryByRole('button', { name: 'Words' })).toBeNull();

    await userEvent.click(await approveButton());
    expect(vi.mocked(approveItem)).toHaveBeenCalledWith(
      STORE,
      'a',
      expect.objectContaining({
        level: 'master',
        topicIds: [],
        newTopics: { names: ['Adjectives', 'Phrasal verbs'], known: TOPICS },
        revision: 4,
      }),
      DEFAULT_SETTINGS.retention,
      schedulers,
      NOW,
    );
  });

  it('keeps focus on a topic when an Inbox update brings new objects', async () => {
    const { snapshot } = setup({
      inbox: [ready('a'), item('b', { state: 'pending' })],
      path: '/inbox/a',
    });
    const work = await screen.findByRole('button', { name: 'Work' });
    work.focus();

    // Another item's draft moves on: the listener sends every item as a new object.
    snapshot([ready('a'), item('b', { state: 'generating' })]);

    expect(document.activeElement).toBe(work);
  });

  it('approves once, however often it is pressed', async () => {
    setup({ inbox: [ready('a'), ready('b')], path: '/inbox/a' });
    const button = await approveButton();

    button.click();
    button.click();
    pressKey('Enter', { ctrlKey: true });

    await vi.waitFor(() => expect(vi.mocked(approveItem)).toHaveBeenCalledTimes(1));
  });

  it('approves with ⌘ or Ctrl+Enter, but not with Enter or from a sheet', async () => {
    const { snapshot } = setup({ inbox: [ready('a'), ready('b')], path: '/inbox/a' });
    await approveButton();

    pressKey('Enter');
    await userEvent.click(screen.getByRole('button', { name: 'New topic' }));
    const field = within(await screen.findByRole('dialog')).getByRole('textbox', { name: 'Name' });
    pressKey('Enter', { ctrlKey: true }, field);
    expect(vi.mocked(approveItem)).not.toHaveBeenCalled();

    await userEvent.keyboard('{Escape}');
    pressKey('Enter', { metaKey: true });
    await vi.waitFor(() => expect(vi.mocked(approveItem)).toHaveBeenCalledTimes(1));

    // The next item takes the shortcut too.
    snapshot([ready('b')]);
    await screen.findByRole('heading', { name: 'meticulous' });
    pressKey('Enter', { ctrlKey: true });
    await vi.waitFor(() => expect(vi.mocked(approveItem)).toHaveBeenCalledTimes(2));
    expect(vi.mocked(approveItem).mock.calls[1]?.[1]).toBe('b');
  });

  it('refuses a draft that changed meanwhile, then approves the new one it shows', async () => {
    const { snapshot } = setup({ inbox: [ready('a')], path: '/inbox/a' });
    vi.mocked(approveItem).mockRejectedValueOnce(new DraftChangedError());

    await userEvent.click(await approveButton());

    expect(
      await findShown('This item changed on another device. Check the new draft.'),
    ).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'meticulous' })).toBeTruthy();

    const question: Proposal = {
      kind: 'question',
      content: QUESTION,
      level: 'recognize',
      topics: [],
      split: undefined,
    };
    snapshot([item('a', { state: 'ready', revision: 4, proposal: question })]);
    expect(await screen.findByRole('heading', { name: QUESTION.question })).toBeTruthy();

    await userEvent.click(await approveButton());
    expect(vi.mocked(approveItem)).toHaveBeenLastCalledWith(
      STORE,
      'a',
      expect.objectContaining({ approved: { kind: 'question', content: QUESTION }, revision: 4 }),
      DEFAULT_SETTINGS.retention,
      schedulers,
      NOW,
    );
  });

  it('says the item was handled elsewhere when a write finds it gone', async () => {
    setup({ inbox: [ready('a')], path: '/inbox/a' });
    vi.mocked(approveItem).mockRejectedValueOnce(new NotInInboxError());

    await userEvent.click(await approveButton());

    expect(await findShown('This item was handled on another device.')).toBeTruthy();
    expect(screen.queryByText('Could not save. Try again.')).toBeNull();
    await backToInboxFocused();

    // Nothing is left to approve, by any means: the shortcut went with the item.
    expect(pressKey('Enter', { ctrlKey: true })).toBe(true);
    await new Promise((resolve) => setTimeout(resolve));
    expect(vi.mocked(approveItem)).toHaveBeenCalledTimes(1);
  });

  it('keeps the screen and says why when saving fails', async () => {
    const { history } = setup({ inbox: [ready('a')], path: '/inbox/a' });
    vi.mocked(approveItem).mockRejectedValueOnce(new Error('offline'));

    await userEvent.click(await approveButton());

    expect(await screen.findByText('Could not save. Try again.')).toBeTruthy();
    expect(history.get()).toBe('/inbox/a');
    expect(((await approveButton()) as HTMLButtonElement).disabled).toBe(false);
  });
});

describe('Inbox item: changes', () => {
  it('edits the capture, which drafts again; ⌘/Ctrl+Enter saves the edit, not the card', async () => {
    const { snapshot } = setup({
      inbox: [ready('a', { context: { sentence: 'Old sentence.' } })],
      path: '/inbox/a',
    });
    const user = userEvent.setup();

    await user.click(await screen.findByRole('button', { name: 'Edit' }));
    expect(((await approveButton()) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByText('Save or cancel the edit first.')).toBeTruthy();

    const text = screen.getByRole('textbox', { name: 'Text' });
    await vi.waitFor(() => expect(document.activeElement).toBe(text));
    await user.clear(text);
    await user.type(text, 'meticulously');
    await user.clear(screen.getByRole('textbox', { name: 'Sentence' }));
    pressKey('Enter', { ctrlKey: true }, text);

    await vi.waitFor(() =>
      expect(vi.mocked(editCapture)).toHaveBeenCalledWith(
        STORE,
        'a',
        { text: 'meticulously', context: {} },
        NOW,
      ),
    );
    expect(vi.mocked(approveItem)).not.toHaveBeenCalled();
    // Focus returns to Edit, where the form was.
    await vi.waitFor(() =>
      expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Edit' })),
    );

    // The new draft from this device's own edit is not news from another device.
    snapshot([item('a', { state: 'pending', revision: 4 }, { text: 'meticulously' })]);
    expect(await screen.findByText('Writing the card')).toBeTruthy();
    expect(
      screen.queryByText('This item changed on another device. Check the new draft.'),
    ).toBeNull();
  });

  it('shows Save busy for the edit only, not while Draft again runs', async () => {
    setup({ inbox: [ready('a')], path: '/inbox/a' });
    const drafting = deferred();
    vi.mocked(redraft).mockReturnValueOnce(drafting.promise);
    await userEvent.click(await screen.findByRole('button', { name: 'Edit' }));

    const menu = await openMenu();
    await userEvent.click(within(menu).getByRole('menuitem', { name: 'Draft again' }));
    await vi.waitFor(() => expect(vi.mocked(redraft)).toHaveBeenCalledWith(STORE, 'a', NOW));

    expect(screen.getByRole('button', { name: 'Save' }).getAttribute('aria-busy')).toBeNull();
    drafting.settle();
  });

  it('cancels an edit with Escape and saves nothing', async () => {
    setup({ inbox: [ready('a')], path: '/inbox/a' });
    await userEvent.click(await screen.findByRole('button', { name: 'Edit' }));
    await userEvent.type(screen.getByRole('textbox', { name: 'Text' }), ' more{Escape}');

    expect(await screen.findByText('text of a')).toBeTruthy();
    expect(screen.queryByRole('textbox', { name: 'Text' })).toBeNull();
    expect(vi.mocked(editCapture)).not.toHaveBeenCalled();
    await vi.waitFor(() =>
      expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Edit' })),
    );
  });

  it('tells the learner when another device restarted the draft', async () => {
    const { snapshot } = setup({ inbox: [ready('a')], path: '/inbox/a' });
    await approveButton();

    snapshot([item('a', { state: 'pending', revision: 4 }, { text: 'regard' })]);

    expect(
      await findShown('This item changed on another device. Check the new draft.'),
    ).toBeTruthy();
    expect(screen.getByText('regard')).toBeTruthy();

    // A Draft again that fails changes nothing, so the notice stays.
    vi.mocked(redraft).mockRejectedValueOnce(new Error('offline'));
    const menu = await openMenu();
    await userEvent.click(within(menu).getByRole('menuitem', { name: 'Draft again' }));
    expect(await screen.findByText('Could not save. Try again.')).toBeTruthy();
    expect(
      await findShown('This item changed on another device. Check the new draft.'),
    ).toBeTruthy();
  });

  it('announces a card that becomes ready, also after a change from another device', async () => {
    const { snapshot } = setup({
      inbox: [item('a', { state: 'generating', revision: 2 })],
      path: '/inbox/a',
    });
    expect(await screen.findByText('Writing the card')).toBeTruthy();
    expect(announced()).toEqual([]);

    snapshot([item('a', { state: 'ready', revision: 2, proposal: PROPOSAL })]);
    expect(announced()).toEqual(['The card is ready.']);

    snapshot([item('a', { state: 'pending', revision: 3 })]);
    expect(announced()).toEqual(['This item changed on another device. Check the new draft.']);

    snapshot([item('a', { state: 'ready', revision: 3, proposal: PROPOSAL })]);
    expect(announced()).toEqual(['The card is ready.']);
  });

  it('changes the kind and drafts again from the menu', async () => {
    setup({ inbox: [ready('a')], path: '/inbox/a' });

    let menu = await openMenu();
    expect(
      within(menu)
        .getAllByRole('menuitem')
        .map((action) => action.textContent),
    ).toEqual(['Change kind to Grammar', 'Change kind to Question', 'Draft again', 'Discard']);
    await userEvent.click(within(menu).getByRole('menuitem', { name: 'Change kind to Question' }));
    await vi.waitFor(() =>
      expect(vi.mocked(setKind)).toHaveBeenCalledWith(STORE, 'a', 'question', NOW),
    );

    menu = await openMenu();
    await userEvent.click(within(menu).getByRole('menuitem', { name: 'Draft again' }));
    await vi.waitFor(() => expect(vi.mocked(redraft)).toHaveBeenCalledWith(STORE, 'a', NOW));
  });

  it('discards from the menu, opens the next item, and Undo restores the item', async () => {
    const { history } = setup({ inbox: [ready('a'), ready('b')] });
    history.set({ value: '/inbox/a' });
    vi.mocked(restoreItem).mockRejectedValueOnce(new Error('offline'));

    const menu = await openMenu();
    await userEvent.click(within(menu).getByRole('menuitem', { name: 'Discard' }));

    expect(vi.mocked(discardItem)).toHaveBeenCalledWith(STORE, 'a', NOW);
    await vi.waitFor(() => expect(history.get()).toBe('/inbox/b'));
    expect(await screen.findByText('Item discarded.')).toBeTruthy();
    // Back does not lead to the discarded item.
    history.back();
    expect(history.get()).toBe('/inbox');

    await userEvent.click(screen.getByRole('button', { name: 'Undo' }));
    await vi.waitFor(() =>
      expect(vi.mocked(restoreItem)).toHaveBeenCalledWith(
        STORE,
        'a',
        DEFAULT_SETTINGS.retention,
        schedulers,
        NOW,
      ),
    );
    // This restore failed: the item can still be restored from the Library.
    expect(
      await screen.findByText('Could not undo. You can restore the item in the Library.'),
    ).toBeTruthy();
  });
});

describe('Inbox item: editing the card', () => {
  /** The card's own term field: related words have a "Word or phrase" field too. */
  const termField = () =>
    screen.getAllByRole('textbox', { name: 'Word or phrase' })[0] as HTMLInputElement;

  it('edits the card in place, and Approve saves the card as edited', async () => {
    setup({ inbox: [ready('a')], path: '/inbox/a' });
    const user = userEvent.setup();

    await user.click(await screen.findByRole('button', { name: 'Edit card' }));
    // The learner starts in the first field.
    await vi.waitFor(() => expect(document.activeElement).toBe(termField()));
    expect(screen.getByText('Your changes are saved when you approve.')).toBeTruthy();
    await user.type(termField(), ' ');
    await user.type(screen.getByRole('textbox', { name: 'Example 1' }), ' Always.');
    await user.click(screen.getByRole('button', { name: 'Done' }));

    // The card reads as edited; focus is back on Edit card.
    const example = 'She keeps meticulous notes of every experiment. Always.';
    expect(screen.getByText(example)).toBeTruthy();
    await vi.waitFor(() =>
      expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Edit card' })),
    );
    expect(screen.getByText('Your changes are saved when you approve.')).toBeTruthy();

    await user.click(await approveButton());
    expect(vi.mocked(approveItem)).toHaveBeenCalledWith(
      STORE,
      'a',
      expect.objectContaining({
        // Tidied: the space typed after the term is not kept.
        approved: { kind: 'vocab', content: { ...VOCAB, examples: [example] } },
        revision: 3,
      }),
      DEFAULT_SETTINGS.retention,
      schedulers,
      NOW,
    );
  });

  it('blocks Approve while the card needs a change, and says what to fix', async () => {
    setup({ inbox: [ready('a')], path: '/inbox/a' });
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Edit card' }));
    await user.clear(termField());

    expect(termField().getAttribute('aria-invalid')).toBe('true');
    const approve = (await approveButton()) as HTMLButtonElement;
    expect(approve.disabled).toBe(true);
    expect(screen.getByText('Fix the card first. Write the word or phrase.')).toBeTruthy();
    expect(pressKey('Enter', { ctrlKey: true })).toBe(true);
    expect(vi.mocked(approveItem)).not.toHaveBeenCalled();

    // Done keeps the fields open and goes to the field to fix.
    await user.click(screen.getByRole('button', { name: 'Done' }));
    expect(document.activeElement).toBe(termField());

    await user.type(termField(), 'meticulous');
    expect(approve.disabled).toBe(false);
    pressKey('Enter', { ctrlKey: true }, termField());
    await vi.waitFor(() => expect(vi.mocked(approveItem)).toHaveBeenCalled());
  });

  it.each<{ name: string; content: Proposal['content'] }>([
    {
      name: 'register before pronunciation',
      content: { ...VOCAB, register: 'r'.repeat(41), ipa: { ...VOCAB.ipa, us: '' } },
    },
    {
      name: 'word family before practice sentences',
      content: {
        ...VOCAB,
        gaps: [{ sentence: 'He is careful.', answer: 'meticulous', alternatives: [] }],
        family: [{ term: '', note: 'adverb' }],
      },
    },
    {
      // Stored Russian first; the learner's order puts Uzbek first.
      name: 'languages in the learner’s order',
      content: {
        ...VOCAB,
        senses: [
          {
            ...(VOCAB.senses[0] as (typeof VOCAB.senses)[number]),
            translations: {
              ru: { text: '', note: 'Said of people.' },
              uz: { text: 'sinchkov', note: 'n'.repeat(201) },
            },
          },
        ],
      },
    },
  ])('names in the hint the field that Done goes to: $name', async ({ content }) => {
    const proposal = { ...PROPOSAL, content } as Proposal;
    setup({ inbox: [ready('a', {}, proposal)], path: '/inbox/a' });
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Edit card' }));

    const hint = (await screen.findByText(/^Fix the card first\. /)).textContent;
    await user.click(screen.getByRole('button', { name: 'Done' }));

    expect(hint).toBe(`Fix the card first. ${messageAt(document.activeElement)}`);
  });

  it('puts focus back in the field after ⌘/Ctrl+Enter, when approving fails', async () => {
    blurWhenDisabled();
    setup({ inbox: [ready('a')], path: '/inbox/a' });
    const user = userEvent.setup();
    const saving = deferred();
    const savingAgain = deferred();
    vi.mocked(approveItem)
      .mockReturnValueOnce(saving.promise)
      .mockReturnValueOnce(savingAgain.promise);
    await user.click(await screen.findByRole('button', { name: 'Edit card' }));
    const example = screen.getByRole('textbox', { name: 'Example 1' }) as HTMLInputElement;
    await user.type(example, ' Always.');

    pressKey('Enter', { ctrlKey: true }, example);
    // The fields wait while the card is saved, which takes focus from the one in use.
    await vi.waitFor(() => expect(document.activeElement).toBe(document.body));
    saving.fail(new Error('offline'));

    expect(await screen.findByText('Could not save. Try again.')).toBeTruthy();
    expect(document.activeElement).toBe(example);

    // Focus that the learner moved elsewhere meanwhile, such as to the draft's heading, stays.
    pressKey('Enter', { ctrlKey: true }, example);
    await vi.waitFor(() => expect(document.activeElement).toBe(document.body));
    const heading = screen.getByRole('heading', { name: 'Draft' });
    heading.focus();
    savingAgain.fail(new Error('offline'));
    await vi.waitFor(() => expect(example.disabled).toBe(false));
    expect(document.activeElement).toBe(heading);
  });

  it('takes focus to the notice when a new draft closes the field the learner approved from', async () => {
    blurWhenDisabled();
    const { snapshot } = setup({ inbox: [ready('a')], path: '/inbox/a' });
    const user = userEvent.setup();
    vi.mocked(approveItem).mockReturnValueOnce(deferred().promise);
    await user.click(await screen.findByRole('button', { name: 'Edit card' }));
    const example = screen.getByRole('textbox', { name: 'Example 1' });
    await user.type(example, ' Always.');
    pressKey('Enter', { ctrlKey: true }, example);
    // Turned off while the card is saved, the field sends focus to the page: still its focus.
    await vi.waitFor(() => expect(document.activeElement).toBe(document.body));

    const next: Proposal = { ...PROPOSAL, content: { ...VOCAB, term: 'regard' } };
    snapshot([item('a', { state: 'ready', revision: 4, proposal: next })]);

    await vi.waitFor(() =>
      expect(document.activeElement?.textContent).toBe(
        'This item changed on another device. Check the new draft.',
      ),
    );
  });

  it('keeps Done waiting while the AI changes the card', async () => {
    setup({ inbox: [ready('a')], path: '/inbox/a' });
    const user = userEvent.setup();
    const changing = deferred();
    AI.refine.mockImplementation(async () => {
      await changing.promise;
      return { ...PROPOSAL, content: { ...VOCAB, term: 'careful' } };
    });
    await user.click(await screen.findByRole('button', { name: 'Edit card' }));
    await user.type(screen.getByRole('textbox', { name: /Ask about this card/ }), 'Simpler');
    await user.click(screen.getByRole('button', { name: 'Change the card' }));

    // Edit card is off meanwhile: closing the fields now would leave focus nowhere.
    const done = screen.getByRole('button', { name: 'Done' }) as HTMLButtonElement;
    expect(done.disabled).toBe(true);
    changing.settle();
    expect(await screen.findByRole('heading', { name: 'Changed: careful' })).toBeTruthy();
  });

  it('drops the edits when a new draft arrives, and takes focus to the notice', async () => {
    const { snapshot } = setup({ inbox: [ready('a')], path: '/inbox/a' });
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Edit card' }));
    await user.type(termField(), 'ly');

    // Chromium reports the focus leaving the field as it removes it; jsdom reports nothing.
    termField().dispatchEvent(new FocusEvent('focusout', { bubbles: true }));
    const next: Proposal = { ...PROPOSAL, content: { ...VOCAB, term: 'regard' } };
    snapshot([item('a', { state: 'ready', revision: 4, proposal: next })]);

    expect(await screen.findByRole('heading', { name: 'regard' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Done' })).toBeNull();
    expect(screen.queryByText('Your changes are saved when you approve.')).toBeNull();
    // The field being typed in went with the edits: focus lands on what happened.
    await vi.waitFor(() =>
      expect(document.activeElement?.textContent).toBe(
        'This item changed on another device. Check the new draft.',
      ),
    );
  });

  it('leaves focus where the learner put it when a new draft arrives', async () => {
    const { snapshot } = setup({ inbox: [ready('a')], path: '/inbox/a' });
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Edit card' }));
    await user.type(termField(), 'ly');
    const composer = screen.getByRole('textbox', { name: /Ask about this card/ });
    await user.click(composer);

    // In the composer, away from the fields that the new draft closes.
    const next: Proposal = { ...PROPOSAL, content: { ...VOCAB, term: 'regard' } };
    snapshot([item('a', { state: 'ready', revision: 4, proposal: next })]);
    expect(await screen.findByRole('heading', { name: 'regard' })).toBeTruthy();
    await new Promise((done) => setTimeout(done, 0));
    expect(document.activeElement).toBe(composer);

    // On the page, where the learner put it after Edit card, which the card written again takes.
    const editCard = screen.getByRole('button', { name: 'Edit card' });
    editCard.focus();
    editCard.blur();
    // The learner's move and the new draft are separate events.
    await new Promise((done) => setTimeout(done, 0));
    snapshot([item('a', { state: 'generating', revision: 5 })]);
    expect(await screen.findByText('Writing the card')).toBeTruthy();
    await new Promise((done) => setTimeout(done, 0));
    expect(document.activeElement).toBe(document.body);
  });
});

describe('Inbox item: writing the card yourself', () => {
  const asked = 'Why is a model API considered stateless?';
  const point = 'The client resends the history.';
  /** The card as written below, tidied for approval. */
  const written = { question: asked, summary: QUESTION.summary, keyPoints: [point] };
  const field = (name: string) => screen.getByRole('textbox', { name }) as HTMLInputElement;
  const checked = (name: string) =>
    (screen.getByRole('radio', { name }) as HTMLInputElement).checked;
  /** The AI's draft of the question, when an automatic attempt succeeds after all. */
  const theirs: Proposal = {
    kind: 'question',
    content: QUESTION,
    level: 'master',
    topics: ['APIs'],
    split: undefined,
  };
  /** A question the AI could not draft, with no automatic attempt left. */
  const failedQuestion = (draft: Partial<Draft> = {}) =>
    item(
      'a',
      { state: 'failed', error: 'quota', retryAt: null, revision: 2, ...draft },
      { kind: 'question', text: asked },
    );

  async function writeQuestion(user: ReturnType<typeof userEvent.setup>) {
    await user.click(await screen.findByRole('button', { name: 'Write it yourself' }));
    await user.type(field('Short answer'), QUESTION.summary);
    await user.type(field('Key point 1'), point);
  }

  it('writes the card by hand when the AI could not, and approves it like a draft', async () => {
    const { setOnline } = setup({ inbox: [failedQuestion()], path: '/inbox/a' });
    const user = userEvent.setup();
    expect(await screen.findByText('The AI could not write this card.')).toBeTruthy();
    expect(
      screen.getByText('The AI has reached its limit for now. Try again in a few minutes.'),
    ).toBeTruthy();

    // Writing needs no connection; only Try again waits for one.
    setOnline(false);
    flush();
    const write = screen.getByRole('button', { name: 'Write it yourself' }) as HTMLButtonElement;
    expect((screen.getByRole('button', { name: 'Try again' }) as HTMLButtonElement).disabled).toBe(
      true,
    );
    expect(write.disabled).toBe(false);
    setOnline(true);
    flush();

    await user.click(write);
    // The fields of the item's kind, with the captured text; the learner starts there.
    await vi.waitFor(() => expect(document.activeElement).toBe(field('Question')));
    expect(field('Question').value).toBe(asked);
    // The kind is known, so it is not asked.
    expect(screen.queryByRole('radiogroup', { name: 'Kind' })).toBeNull();
    expect(screen.queryByText('The AI could not write this card.')).toBeNull();
    expect(screen.getByText('Your card is saved when you approve.')).toBeTruthy();
    const approve = (await approveButton()) as HTMLButtonElement;
    expect(approve.disabled).toBe(true);
    expect(screen.getByText('Fix the card first. Write a short answer.')).toBeTruthy();
    // Nothing is written yet, so no field says what it needs: Approve's hint names the first.
    expect(screen.queryByText('Write a short answer.')).toBeNull();
    expect(screen.queryByText('Write at least one key point.')).toBeNull();

    // Done shows every message, and goes to the first.
    await user.click(screen.getByRole('button', { name: 'Done' }));
    expect(document.activeElement).toBe(field('Short answer'));
    expect(screen.getByText('Write a short answer.')).toBeTruthy();
    expect(screen.getByText('Write at least one key point.')).toBeTruthy();

    await user.type(field('Short answer'), QUESTION.summary);
    await user.type(field('Key point 1'), point);
    await user.click(screen.getByRole('button', { name: 'Done' }));
    expect(screen.getByText(point)).toBeTruthy();
    expect(screen.getByText('Your card is saved when you approve.')).toBeTruthy();
    // Level and topics as for a draft, with nothing suggested.
    expect(checked('Recognize')).toBe(true);
    expect(pressed('Work')).toBe('false');
    await user.click(approve);

    expect(vi.mocked(approveItem)).toHaveBeenCalledWith(
      STORE,
      'a',
      expect.objectContaining({
        approved: { kind: 'question', content: written },
        level: 'recognize',
        topicIds: [],
        revision: 2,
      }),
      DEFAULT_SETTINGS.retention,
      schedulers,
      NOW,
    );
  });

  it('hides the actions that would drop the learner’s card; Cancel goes back to the draft', async () => {
    setup({ inbox: [failedQuestion()], path: '/inbox/a' });
    const user = userEvent.setup();
    const entries = (menu: HTMLElement) =>
      within(menu)
        .getAllByRole('menuitem')
        .map((action) => action.textContent);
    await writeQuestion(user);

    // A new draft would replace their card without a word.
    expect(entries(await openMenu())).toEqual(['Discard']);
    await user.keyboard('{Escape}');
    await vi.waitFor(() => expect(screen.queryByRole('menu')).toBeNull());
    // The closed menu gives focus back to its button a frame later. Wait for it, so it cannot
    // land after Cancel and take focus from the heading on a slow machine.
    await vi.waitFor(() =>
      expect(document.activeElement).toBe(screen.getByRole('button', { name: 'More actions' })),
    );

    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(await screen.findByText('The AI could not write this card.')).toBeTruthy();
    expect(screen.queryByRole('textbox', { name: 'Short answer' })).toBeNull();
    await vi.waitFor(() =>
      expect(document.activeElement).toBe(screen.getByRole('heading', { name: 'Draft' })),
    );
    expect(entries(await openMenu())).toEqual([
      'Change kind to Word or phrase',
      'Change kind to Grammar',
      'Draft again',
      'Discard',
    ]);
  });

  it('asks for the kind first when the AI was to decide, and keeps what was written for each', async () => {
    const change = { text: 'meticulous' };
    // The last draft, asked for again, found another kind: it does not count now.
    const waiting = item(
      'a',
      { state: 'failed', error: 'quota', retryAt: minutes(5), proposal: PROPOSAL },
      change,
    );
    const { snapshot } = setup({ inbox: [waiting], path: '/inbox/a' });
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Write it yourself' }));

    // Nothing is chosen for the learner, and they start at the choice.
    const kinds = within(screen.getByRole('radiogroup', { name: 'Kind' })).getAllByRole('radio');
    expect(kinds.map((kind) => (kind as HTMLInputElement).checked)).toEqual([false, false, false]);
    await vi.waitFor(() => expect(document.activeElement).toBe(kinds[0]));
    expect(screen.getByText('Choose the kind of card to write.')).toBeTruthy();
    expect(screen.queryByText('The AI is busy.')).toBeNull();
    expect(((await approveButton()) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByText('Choose the kind of card first.')).toBeTruthy();
    // The automatic attempt starts meanwhile: the learner's choice stays, with no shimmer.
    snapshot([item('a', { state: 'generating', attempts: 2 }, change)]);
    expect(screen.queryByText('Writing the card')).toBeNull();
    expect(document.activeElement).toBe(kinds[0]);

    await user.click(screen.getByRole('radio', { name: 'Word or phrase' }));
    const term = () => screen.getAllByRole('textbox', { name: 'Word or phrase' })[0];
    await vi.waitFor(() => expect(document.activeElement).toBe(term()));
    expect((term() as HTMLInputElement).value).toBe('meticulous');
    await user.type(field('Meaning in simple English'), 'Very careful.');

    await user.click(screen.getByRole('radio', { name: 'Question' }));
    expect(field('Question').value).toBe('meticulous');
    await user.click(screen.getByRole('radio', { name: 'Word or phrase' }));
    expect(field('Meaning in simple English').value).toBe('Very careful.');
  });

  it('keeps the learner’s card when the AI’s draft arrives, and lets them choose either', async () => {
    const waiting = failedQuestion({ retryAt: minutes(1), revision: 3 });
    const { snapshot } = setup({ inbox: [waiting], path: '/inbox/a' });
    const user = userEvent.setup();
    await writeQuestion(user);

    // The automatic attempt succeeds, for the same draft: nothing of theirs is replaced.
    snapshot([ready('a', { kind: 'question', text: asked }, theirs)]);
    expect(await findShown('The AI has written a card too.')).toBeTruthy();
    expect(announced()).toEqual(['The AI has written a card too.']);
    expect(field('Short answer').value).toBe(QUESTION.summary);
    expect(field('Key point 1').value).toBe(point);
    // The AI's level and topics belong to its card.
    expect(checked('Recognize')).toBe(true);
    expect(screen.queryByRole('button', { name: 'APIs' })).toBeNull();

    await user.click(screen.getByRole('button', { name: "Use the AI's card" }));
    expect(screen.getByText("This is the AI's card. Your card is kept.")).toBeTruthy();
    expect(screen.getByText(QUESTION.keyPoints[1] as string)).toBeTruthy();
    expect(checked('Master')).toBe(true);
    expect(pressed('APIs')).toBe('true');
    // Switching is not news: screen readers heard of the AI's card once, when it came.
    expect(announced()).toEqual(['The AI has written a card too.']);

    await user.click(screen.getByRole('button', { name: 'Use your card' }));
    expect(screen.getByText(point)).toBeTruthy();
    expect(screen.queryByText(QUESTION.keyPoints[1] as string)).toBeNull();
    expect(announced()).toEqual(['The AI has written a card too.']);
    await user.click(await approveButton());
    expect(vi.mocked(approveItem)).toHaveBeenCalledWith(
      STORE,
      'a',
      expect.objectContaining({ approved: { kind: 'question', content: written }, revision: 3 }),
      DEFAULT_SETTINGS.retention,
      schedulers,
      NOW,
    );
  });

  it('approves the AI’s card, with its level and topics, when the learner chose it', async () => {
    const { snapshot } = setup({
      inbox: [failedQuestion({ retryAt: minutes(1), revision: 3 })],
      path: '/inbox/a',
    });
    const user = userEvent.setup();
    await writeQuestion(user);
    snapshot([ready('a', { kind: 'question', text: asked }, theirs)]);
    await user.click(await screen.findByRole('button', { name: "Use the AI's card" }));

    await user.click(await approveButton());
    expect(vi.mocked(approveItem)).toHaveBeenCalledWith(
      STORE,
      'a',
      expect.objectContaining({
        approved: { kind: 'question', content: QUESTION },
        level: 'master',
        topicIds: [],
        newTopics: { names: ['APIs'], known: TOPICS },
        revision: 3,
      }),
      DEFAULT_SETTINGS.retention,
      schedulers,
      NOW,
    );
  });

  it('goes back from the kind to the waiting draft with Cancel', async () => {
    setup({
      inbox: [item('a', { state: 'failed', error: 'quota', retryAt: minutes(5) })],
      path: '/inbox/a',
    });
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Write it yourself' }));
    expect(screen.getByRole('radiogroup', { name: 'Kind' })).toBeTruthy();

    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(await screen.findByText('The AI is busy.')).toBeTruthy();
    expect(screen.queryByRole('radiogroup', { name: 'Kind' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Write it yourself' })).toBeTruthy();
    await vi.waitFor(() =>
      expect(document.activeElement).toBe(screen.getByRole('heading', { name: 'Draft' })),
    );
  });

  it('shows the AI’s draft when it arrives before the learner picked a kind', async () => {
    const { snapshot } = setup({
      inbox: [item('a', { state: 'failed', error: 'quota', retryAt: minutes(1), revision: 3 })],
      path: '/inbox/a',
    });
    await userEvent.click(await screen.findByRole('button', { name: 'Write it yourself' }));
    expect(screen.getByRole('radiogroup', { name: 'Kind' })).toBeTruthy();

    snapshot([ready('a')]);
    expect(await screen.findByRole('heading', { name: 'meticulous' })).toBeTruthy();
    expect(screen.queryByRole('radiogroup', { name: 'Kind' })).toBeNull();
    expect(announced()).toEqual(['The card is ready.']);
  });

  it('drops the learner’s card when a new draft is asked for, as it drops edits', async () => {
    const { snapshot } = setup({ inbox: [failedQuestion()], path: '/inbox/a' });
    const user = userEvent.setup();
    await writeQuestion(user);

    snapshot([item('a', { state: 'generating', revision: 3 }, { kind: 'question', text: asked })]);
    expect(await screen.findByText('Writing the card')).toBeTruthy();
    expect(screen.queryByRole('radiogroup', { name: 'Kind' })).toBeNull();
    expect(screen.queryByRole('textbox', { name: 'Short answer' })).toBeNull();
  });

  it('asks the AI about the card the learner wrote, and changes it', async () => {
    setup({ inbox: [failedQuestion()], path: '/inbox/a' });
    const user = userEvent.setup();
    await writeQuestion(user);
    const changed = { ...written, notes: 'Changed as asked.' };
    AI.ask.mockResolvedValue('An answer.');
    AI.refine.mockResolvedValue({
      kind: 'question',
      content: changed,
      level: 'master',
      topics: [],
      split: undefined,
    });

    const composer = screen.getByRole('textbox', { name: /Ask about this card/ });
    await user.type(composer, 'Is it true?');
    await user.click(screen.getByRole('button', { name: 'Ask' }));
    expect(
      await screen.findByText('An answer.', { selector: 'p:not(.visually-hidden)' }),
    ).toBeTruthy();
    expect(AI.ask).toHaveBeenCalledWith(
      { kind: 'question', content: expect.objectContaining(written), question: 'Is it true?' },
      expect.anything(),
    );

    await user.type(composer, 'Add a note.');
    await user.click(screen.getByRole('button', { name: 'Change the card' }));
    expect(await screen.findByText('Changed as asked.')).toBeTruthy();
    // Sent with no suggestions of the AI's: the learner wrote this card.
    expect(AI.refine).toHaveBeenCalledWith(
      expect.objectContaining({
        proposal: expect.objectContaining({ kind: 'question', level: 'recognize', topics: [] }),
      }),
      expect.anything(),
    );
  });
});

describe('Inbox item: Ask the AI', () => {
  const composer = () =>
    screen.getByRole('textbox', { name: 'Ask about this card, or ask for a change' });
  const thread = () => screen.getByRole('list', { name: 'Questions and changes' });
  const CHANGED_CARD = 'The card was changed. The changed parts are highlighted.';

  it('asks with ⌘/Ctrl+Enter, not approving; the answer can be added to the notes', async () => {
    setup({ inbox: [ready('a')], path: '/inbox/a' });
    const user = userEvent.setup();
    AI.ask.mockResolvedValue('It describes care with details.');

    await user.type(await screen.findByRole('textbox', { name: /Ask about this card/ }), 'Why?');
    pressKey('Enter', { ctrlKey: true }, composer());

    expect(AI.ask).toHaveBeenCalledWith(
      { kind: 'vocab', content: VOCAB, question: 'Why?' },
      { signal: expect.any(AbortSignal) },
    );
    expect(vi.mocked(approveItem)).not.toHaveBeenCalled();
    expect(await findShown('It describes care with details.')).toBeTruthy();
    expect((composer() as HTMLTextAreaElement).value).toBe('');
    expect(within(thread()).getByText('Why?')).toBeTruthy();
    expect(announced()).toContain('It describes care with details.');

    await user.click(screen.getByRole('button', { name: 'Add to notes' }));
    expect(await findShown('Added to notes.')).toBeTruthy();
    expect(document.activeElement).toBe(composer());
    expect(screen.getByRole('heading', { name: 'Notes' })).toBeTruthy();

    await user.click(await approveButton());
    expect(vi.mocked(approveItem).mock.calls[0]?.[2].approved).toEqual({
      kind: 'vocab',
      content: { ...VOCAB, notes: 'It describes care with details.' },
    });
  });

  it('changes the card: Approve waits meanwhile, and the changed parts stay marked until an edit', async () => {
    setup({ inbox: [ready('a')], path: '/inbox/a' });
    const user = userEvent.setup();
    const changing = deferred();
    const changed: Proposal = {
      ...PROPOSAL,
      content: { ...VOCAB, examples: [...VOCAB.examples, 'Her plans were meticulous.'] },
    };
    AI.refine.mockImplementation(async () => {
      await changing.promise;
      return changed;
    });

    await user.type(await screen.findByRole('textbox', { name: /Ask about this card/ }), 'More');
    await user.click(screen.getByRole('button', { name: 'Change the card' }));

    expect(AI.refine).toHaveBeenCalledWith(
      {
        languages: DEFAULT_SETTINGS.translationLanguages,
        aboutMe: DEFAULT_SETTINGS.aboutMe,
        proposal: { ...PROPOSAL, split: undefined },
        request: 'More',
        topics: ['Work'],
      },
      { signal: expect.any(AbortSignal) },
    );
    expect(within(thread()).getByText('Changing the card')).toBeTruthy();
    expect(((await approveButton()) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByText('The AI is changing the card.')).toBeTruthy();
    const editCard = screen.getByRole('button', { name: 'Edit card' }) as HTMLButtonElement;
    expect(editCard.disabled).toBe(true);

    changing.settle();
    expect(await findShown(CHANGED_CARD)).toBeTruthy();
    // Only the new example is marked.
    const marked = screen.getAllByText('Changed:', { selector: '.visually-hidden' });
    expect(marked.map((mark) => mark.closest('li')?.textContent)).toEqual([
      'Changed: Her plans were meticulous.',
    ]);
    expect(((await approveButton()) as HTMLButtonElement).disabled).toBe(false);

    // The next edit ends the marks.
    await user.click(editCard);
    await user.type(screen.getByRole('textbox', { name: 'Example 1' }), ' ');
    await user.click(screen.getByRole('button', { name: 'Done' }));
    expect(screen.queryByText('Changed:', { selector: '.visually-hidden' })).toBeNull();
    expect(screen.getByText('Her plans were meticulous.')).toBeTruthy();
  });

  it('says why the AI failed, every time, and Try again asks again', async () => {
    setup({ inbox: [ready('a')], path: '/inbox/a' });
    const user = userEvent.setup();
    const QUOTA = 'The AI has reached its limit for now. Try again in a few minutes.';
    AI.ask
      .mockRejectedValueOnce(new AiError('quota'))
      .mockRejectedValueOnce(new AiError('quota'))
      .mockResolvedValueOnce('Because.');

    await user.type(await screen.findByRole('textbox', { name: /Ask about this card/ }), 'Why?');
    await user.click(screen.getByRole('button', { name: 'Ask' }));
    expect(await findShown(QUOTA)).toBeTruthy();
    const news = () => screen.getByText(QUOTA, { selector: '.visually-hidden[role="status"] *' });
    const first = news();

    // The same words again are news again: a live region reads only what changes in it.
    await user.click(within(thread()).getByRole('button', { name: 'Try again' }));
    await vi.waitFor(() => expect(news()).not.toBe(first));

    await user.click(within(thread()).getByRole('button', { name: 'Try again' }));
    expect(await findShown('Because.')).toBeTruthy();
    expect(AI.ask).toHaveBeenCalledTimes(3);
  });

  it('starts nothing while the card is approved: the composer and Try again wait', async () => {
    setup({ inbox: [ready('a')], path: '/inbox/a' });
    const user = userEvent.setup();
    const saving = deferred();
    vi.mocked(approveItem).mockReturnValueOnce(saving.promise);
    AI.refine.mockRejectedValueOnce(new AiError('quota'));

    await user.type(await screen.findByRole('textbox', { name: /Ask about this card/ }), 'More');
    await user.click(screen.getByRole('button', { name: 'Change the card' }));
    const retry = await within(thread()).findByRole('button', { name: 'Try again' });
    await user.click(await approveButton());

    expect((composer() as HTMLTextAreaElement).disabled).toBe(true);
    expect((retry as HTMLButtonElement).disabled).toBe(true);
    saving.fail(new Error('offline'));
    expect(await screen.findByText('Could not save. Try again.')).toBeTruthy();
    expect((retry as HTMLButtonElement).disabled).toBe(false);
  });

  it('changes the card as tidied for approval, and closes its fields to show the marks', async () => {
    setup({ inbox: [ready('a')], path: '/inbox/a' });
    const user = userEvent.setup();
    AI.refine.mockResolvedValue({ ...PROPOSAL, content: { ...VOCAB, term: 'careful' } });
    await user.click(await screen.findByRole('button', { name: 'Edit card' }));
    // A row added and left blank is not part of the card.
    await user.click(screen.getByRole('button', { name: 'Add an example' }));

    await user.type(composer(), 'Simpler');
    await user.click(screen.getByRole('button', { name: 'Change the card' }));

    expect(AI.refine.mock.calls[0]?.[0].proposal.content).toEqual(VOCAB);
    expect(await screen.findByRole('heading', { name: 'Changed: careful' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Done' })).toBeNull();
  });

  it('refuses a change that comes back as another kind of card', async () => {
    setup({ inbox: [ready('a')], path: '/inbox/a' });
    const user = userEvent.setup();
    AI.refine.mockResolvedValue({
      ...PROPOSAL,
      kind: 'question',
      content: QUESTION,
      split: undefined,
    });

    await user.type(await screen.findByRole('textbox', { name: /Ask about this card/ }), 'Shorter');
    await user.click(screen.getByRole('button', { name: 'Change the card' }));

    expect(await findShown("The AI's answer was not usable. Try again.")).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'meticulous' })).toBeTruthy();
  });

  it('adds an answer to the notes only while the AI is not changing the card', async () => {
    setup({ inbox: [ready('a')], path: '/inbox/a' });
    const user = userEvent.setup();
    const changing = deferred();
    AI.ask.mockResolvedValue('Because.');
    AI.refine.mockImplementation(async () => {
      await changing.promise;
      return { ...PROPOSAL, content: { ...VOCAB, examples: ['A new one.'] } };
    });

    await user.type(await screen.findByRole('textbox', { name: /Ask about this card/ }), 'Why?');
    await user.click(screen.getByRole('button', { name: 'Ask' }));
    const add = await screen.findByRole('button', { name: 'Add to notes' });
    await user.type(composer(), 'Shorter');
    await user.click(screen.getByRole('button', { name: 'Change the card' }));

    // The change would replace the card as it was when it started, and the note with it.
    expect((add as HTMLButtonElement).disabled).toBe(true);
    changing.settle();
    expect(await findShown(CHANGED_CARD)).toBeTruthy();
    await user.click(add);
    await user.click(await approveButton());
    expect(vi.mocked(approveItem).mock.calls[0]?.[2].approved.content).toMatchObject({
      examples: ['A new one.'],
      notes: 'Because.',
    });
  });

  it('stops a request and gives its words back; a new draft stops a change', async () => {
    const { snapshot } = setup({ inbox: [ready('a')], path: '/inbox/a' });
    const user = userEvent.setup();
    const waiting = deferred();
    AI.ask.mockImplementation(async () => {
      await waiting.promise;
      return 'Too late.';
    });
    AI.refine.mockImplementation(async () => {
      await waiting.promise;
      return { ...PROPOSAL, content: { ...VOCAB, term: 'late' } };
    });

    await user.type(await screen.findByRole('textbox', { name: /Ask about this card/ }), 'Why?');
    await user.click(screen.getByRole('button', { name: 'Ask' }));
    await user.click(within(thread()).getByRole('button', { name: 'Stop' }));
    expect(screen.queryByRole('list', { name: 'Questions and changes' })).toBeNull();
    expect((composer() as HTMLTextAreaElement).value).toBe('Why?');
    expect(document.activeElement).toBe(composer());

    await user.click(screen.getByRole('button', { name: 'Change the card' }));
    const next: Proposal = { ...PROPOSAL, content: { ...VOCAB, term: 'regard' } };
    snapshot([item('a', { state: 'ready', revision: 4, proposal: next })]);
    waiting.settle();
    // Let both stopped requests finish before looking.
    await new Promise((done) => setTimeout(done, 0));
    flush();

    expect(screen.getByRole('heading', { name: 'regard' })).toBeTruthy();
    expect((composer() as HTMLTextAreaElement).value).toBe('Why?');
    expect(screen.queryByText('Too late.')).toBeNull();
    expect(screen.queryByRole('heading', { name: 'late' })).toBeNull();
    expect(screen.queryByText('Your changes are saved when you approve.')).toBeNull();
  });

  it('ends a change a new draft stopped, and keeps it in the thread past new words', async () => {
    const { snapshot } = setup({ inbox: [ready('a')], path: '/inbox/a' });
    const user = userEvent.setup();
    let signal: AbortSignal | undefined;
    AI.refine.mockImplementation((_request, options) => {
      signal = options?.signal;
      return new Promise(() => {});
    });
    AI.ask.mockImplementation(() => new Promise(() => {}));

    await user.type(await screen.findByRole('textbox', { name: /Ask about this card/ }), 'Shorter');
    await user.click(screen.getByRole('button', { name: 'Change the card' }));
    await user.type(composer(), 'Why?');
    snapshot([item('a', { state: 'ready', revision: 4, proposal: PROPOSAL })]);
    flush();

    expect(signal?.aborted).toBe(true);
    expect((composer() as HTMLTextAreaElement).value).toBe('Why?');
    const stopped = within(thread()).getByRole('listitem');
    expect(stopped.textContent).toContain('Shorter');
    expect(stopped.textContent).toContain('Stopped.');
    // Nothing runs any more: the learner asks at once, and the stopped change stays.
    await user.click(screen.getByRole('button', { name: 'Ask' }));
    const turns = within(thread()).getAllByRole('listitem');
    expect(turns.map((turn) => turn.textContent?.includes('Stopped.'))).toEqual([true, false]);
    expect(turns[1]?.textContent).toContain('Why?');
  });

  describe('after a new draft gave a change’s words back to the composer', () => {
    /** Sends "Shorter" as a change, then another device drafts the card again. */
    const changeThenRedraft = async () => {
      const { snapshot } = setup({ inbox: [ready('a')], path: '/inbox/a' });
      const user = userEvent.setup();
      AI.refine.mockImplementation(() => new Promise(() => {}));
      await user.type(
        await screen.findByRole('textbox', { name: /Ask about this card/ }),
        'Shorter',
      );
      await user.click(screen.getByRole('button', { name: 'Change the card' }));
      snapshot([item('a', { state: 'ready', revision: 4, proposal: PROPOSAL })]);
      flush();
      expect((composer() as HTMLTextAreaElement).value).toBe('Shorter');
      return user;
    };

    it('sends them with one press', async () => {
      AI.ask.mockImplementation(() => new Promise(() => {}));
      const user = await changeThenRedraft();

      await user.click(screen.getByRole('button', { name: 'Ask' }));
      flush();
      expect(AI.ask).toHaveBeenCalledTimes(1);
      expect(AI.ask).toHaveBeenCalledWith(
        expect.objectContaining({ question: 'Shorter' }),
        expect.anything(),
      );
      expect((composer() as HTMLTextAreaElement).value).toBe('');
      expect(within(thread()).getByRole('listitem').textContent).toContain('Shorter');
    });

    it('keeps them once when the learner types on', async () => {
      const user = await changeThenRedraft();

      await user.type(composer(), ' please');
      flush();
      expect((composer() as HTMLTextAreaElement).value).toBe('Shorter please');
      expect(screen.queryByRole('list', { name: 'Questions and changes' })).toBeNull();
    });

    it('keeps them when the learner tries an earlier request again', async () => {
      const { snapshot } = setup({ inbox: [ready('a')], path: '/inbox/a' });
      const user = userEvent.setup();
      AI.ask
        .mockRejectedValueOnce(new AiError('failed'))
        .mockImplementation(() => new Promise(() => {}));
      AI.refine.mockImplementation(() => new Promise(() => {}));
      await user.type(await screen.findByRole('textbox', { name: /Ask about this card/ }), 'Why?');
      await user.click(screen.getByRole('button', { name: 'Ask' }));
      const tryAgain = await within(thread()).findByRole('button', { name: 'Try again' });
      await user.type(composer(), 'Shorter');
      await user.click(screen.getByRole('button', { name: 'Change the card' }));
      snapshot([item('a', { state: 'ready', revision: 4, proposal: PROPOSAL })]);
      flush();

      await user.click(tryAgain);
      flush();
      expect((composer() as HTMLTextAreaElement).value).toBe('Shorter');
      const turns = within(thread()).getAllByRole('listitem');
      expect(turns).toHaveLength(1);
      expect(turns[0]?.textContent).toContain('Why?');
      expect(within(thread()).queryByText('Changing the card')).toBeNull();
    });
  });

  it('keeps the learner’s words in the thread when they wrote new ones before Stop', async () => {
    setup({ inbox: [ready('a')], path: '/inbox/a' });
    const user = userEvent.setup();
    AI.ask.mockImplementation(() => new Promise(() => {}));

    await user.type(await screen.findByRole('textbox', { name: /Ask about this card/ }), 'Why?');
    await user.click(screen.getByRole('button', { name: 'Ask' }));
    await user.type(composer(), 'And how?');
    await user.click(within(thread()).getByRole('button', { name: 'Stop' }));

    expect((composer() as HTMLTextAreaElement).value).toBe('And how?');
    const turn = within(thread()).getByRole('listitem');
    expect(turn.textContent).toContain('Why?');
    expect(turn.textContent).toContain('Stopped.');
  });

  it('does not let a stopped request end the one asked after it', async () => {
    setup({ inbox: [ready('a')], path: '/inbox/a' });
    const user = userEvent.setup();
    const first = deferred();
    AI.ask
      .mockImplementationOnce(async () => {
        await first.promise;
        return 'Too late.';
      })
      .mockImplementationOnce(() => new Promise(() => {}));

    await user.type(await screen.findByRole('textbox', { name: /Ask about this card/ }), 'Why?');
    await user.click(screen.getByRole('button', { name: 'Ask' }));
    await user.click(within(thread()).getByRole('button', { name: 'Stop' }));
    await user.click(screen.getByRole('button', { name: 'Ask' }));
    first.settle();
    await new Promise((done) => setTimeout(done, 0));
    flush();

    // The second request still runs: one at a time, with its Stop, and no stray answer.
    expect(within(thread()).getByText('Writing the answer')).toBeTruthy();
    expect(within(thread()).getByRole('button', { name: 'Stop' })).toBeTruthy();
    expect(screen.queryByText('Too late.')).toBeNull();
  });

  it('stops a running request when the learner leaves the screen', async () => {
    const { history } = setup({ inbox: [ready('a')], path: '/inbox/a' });
    const user = userEvent.setup();
    let signal: AbortSignal | undefined;
    AI.ask.mockImplementation((_question, options) => {
      signal = options?.signal;
      return new Promise(() => {});
    });

    await user.type(await screen.findByRole('textbox', { name: /Ask about this card/ }), 'Why?');
    await user.click(screen.getByRole('button', { name: 'Ask' }));
    expect(signal?.aborted).toBe(false);
    history.set({ value: '/inbox' });

    await vi.waitFor(() => expect(signal?.aborted).toBe(true));
  });

  it('waits for a connection, and asks for changes only to a card that passes its checks', async () => {
    const { setOnline } = setup({ inbox: [ready('a')], path: '/inbox/a' });
    const user = userEvent.setup();
    await user.type(await screen.findByRole('textbox', { name: /Ask about this card/ }), 'Why?');
    await user.click(screen.getByRole('button', { name: 'Edit card' }));
    await user.clear(screen.getAllByRole('textbox', { name: 'Word or phrase' })[0] as HTMLElement);

    const ask = screen.getByRole('button', { name: 'Ask' }) as HTMLButtonElement;
    const change = screen.getByRole('button', { name: 'Change the card' }) as HTMLButtonElement;
    expect(ask.disabled).toBe(false);
    expect(change.disabled).toBe(true);
    expect(screen.getByText('Fix the card first to ask for a change.')).toBeTruthy();

    setOnline(false);
    flush();
    expect(ask.disabled).toBe(true);
    expect(screen.getByText('No connection. Asking the AI needs the internet.')).toBeTruthy();
    pressKey('Enter', { ctrlKey: true }, composer());
    expect(AI.ask).not.toHaveBeenCalled();
  });
});

describe('Inbox item: word family', () => {
  const MEMBERS = [{ term: 'meticulously', note: 'adverb' }, { term: 'meticulousness' }];
  const FAMILY: Proposal = { ...PROPOSAL, content: { ...VOCAB, family: MEMBERS } };
  const learnToo = (term: string) =>
    screen.getByRole('button', { name: `Learn this too: ${term}` });

  it('captures the marked members as Inbox items once the card is approved', async () => {
    const { history } = setup({ inbox: [ready('a', {}, FAMILY), ready('b')], path: '/inbox/a' });
    const user = userEvent.setup();
    const saving = deferred();
    vi.mocked(approveItem).mockReturnValueOnce(saving.promise);

    await user.click(await screen.findByRole('button', { name: 'Learn this too: meticulousness' }));
    expect(learnToo('meticulousness').getAttribute('aria-pressed')).toBe('true');
    expect(learnToo('meticulously').getAttribute('aria-pressed')).toBe('false');
    expect(
      screen.getByText('Learn this too adds the word to your Inbox when you approve.'),
    ).toBeTruthy();

    await user.click(await approveButton());
    // Not before the card is approved, and the marks wait meanwhile.
    expect(vi.mocked(captureRelated)).not.toHaveBeenCalled();
    expect((learnToo('meticulously') as HTMLButtonElement).disabled).toBe(true);
    saving.settle();

    await vi.waitFor(() => expect(history.get()).toBe('/inbox/b'));
    expect(vi.mocked(captureRelated)).toHaveBeenCalledWith(
      STORE,
      expect.objectContaining({ id: 'a', siblingKey: 'a' }),
      [{ id: 'new-1', term: 'meticulousness' }],
      NOW,
    );
    expect(await screen.findByText('Added 1 related word to your Inbox.')).toBeTruthy();
  });

  it('leaves out a member the learner removed, and captures nothing when approving fails', async () => {
    setup({ inbox: [ready('a', {}, FAMILY)], path: '/inbox/a' });
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Learn this too: meticulously' }));
    await user.click(learnToo('meticulousness'));

    await user.click(screen.getByRole('button', { name: 'Edit card' }));
    await user.click(screen.getByRole('button', { name: 'Remove Related word 1' }));
    await user.click(screen.getByRole('button', { name: 'Done' }));

    vi.mocked(approveItem).mockRejectedValueOnce(new Error('offline'));
    await user.click(await approveButton());
    expect(await screen.findByText('Could not save. Try again.')).toBeTruthy();
    expect(vi.mocked(captureRelated)).not.toHaveBeenCalled();

    await user.click(await approveButton());
    await vi.waitFor(() =>
      expect(vi.mocked(captureRelated)).toHaveBeenCalledWith(
        STORE,
        expect.anything(),
        [{ id: expect.any(String), term: 'meticulousness' }],
        NOW,
      ),
    );
  });

  it('says when the members could not be added; Try again adds them under the same ids', async () => {
    setup({ inbox: [ready('a', {}, FAMILY)], path: '/inbox/a' });
    const user = userEvent.setup();
    vi.mocked(captureRelated).mockRejectedValueOnce(new Error('unavailable'));

    await user.click(await screen.findByRole('button', { name: 'Learn this too: meticulously' }));
    await user.click(learnToo('meticulousness'));
    await user.click(await approveButton());

    expect(await screen.findByText('Could not add the related words to your Inbox.')).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('Added 2 related words to your Inbox.')).toBeTruthy();

    // The first try may have been saved with its answer lost: the same ids save nothing twice.
    const calls = vi.mocked(captureRelated).mock.calls.map((call) => call[2]);
    const related = [
      { id: 'new-1', term: 'meticulously' },
      { id: 'new-2', term: 'meticulousness' },
    ];
    expect(calls).toEqual([related, related]);
  });

  it('keeps focus on Learn this too when an Inbox update brings new objects', async () => {
    const { snapshot } = setup({ inbox: [ready('a', {}, FAMILY)], path: '/inbox/a' });
    const chip = await screen.findByRole('button', { name: 'Learn this too: meticulously' });
    chip.focus();

    // The listener parses every item again: the same draft arrives as new objects.
    snapshot([ready('a', {}, structuredClone(FAMILY))]);

    expect(document.activeElement).toBe(chip);
  });

  it('waits while the AI changes the card, which draws the family again', async () => {
    setup({ inbox: [ready('a', {}, FAMILY)], path: '/inbox/a' });
    const user = userEvent.setup();
    const changing = deferred();
    AI.refine.mockImplementation(async () => {
      await changing.promise;
      return { ...FAMILY, content: { ...VOCAB, family: MEMBERS, term: 'careful' } };
    });
    await user.type(await screen.findByRole('textbox', { name: /Ask about this card/ }), 'Simpler');
    await user.click(screen.getByRole('button', { name: 'Change the card' }));

    // Focus on a member's row would go with it when the change lands.
    expect((learnToo('meticulously') as HTMLButtonElement).disabled).toBe(true);
    changing.settle();
    expect(await screen.findByRole('heading', { name: 'Changed: careful' })).toBeTruthy();
    expect((learnToo('meticulously') as HTMLButtonElement).disabled).toBe(false);
  });

  it('forgets the marks when a new draft arrives', async () => {
    const { snapshot } = setup({ inbox: [ready('a', {}, FAMILY)], path: '/inbox/a' });
    await userEvent.click(
      await screen.findByRole('button', { name: 'Learn this too: meticulously' }),
    );

    snapshot([item('a', { state: 'ready', revision: 4, proposal: FAMILY })]);
    expect(learnToo('meticulously').getAttribute('aria-pressed')).toBe('false');
  });
});

describe('Inbox item: split', () => {
  const PARTS = ['What is batching?', 'What is a KV cache?'];
  const SPLIT: Proposal = {
    kind: 'question',
    content: QUESTION,
    level: 'recognize',
    topics: [],
    split: PARTS,
  };
  const OFFER = 'This asks several things. Learn them as separate questions?';
  const part = (id: string, text: string) => item(id, {}, { kind: 'question', text });

  it('replaces the question with one Inbox item per part, and opens the first', async () => {
    const { history, snapshot } = setup({ inbox: [ready('q', {}, SPLIT)] });
    history.set({ value: '/inbox/q' });
    const user = userEvent.setup();
    const splitting = deferred();
    vi.mocked(splitItem).mockImplementationOnce(async () => {
      await splitting.promise;
      return ['p1', 'p2'];
    });

    const offer = await screen.findByRole('region', { name: OFFER });
    expect(
      within(offer)
        .getAllByRole('listitem')
        .map((entry) => entry.textContent),
    ).toEqual(PARTS);
    await user.click(within(offer).getByRole('button', { name: 'Split' }));

    expect(vi.mocked(splitItem)).toHaveBeenCalledWith(STORE, 'q', PARTS, 3, NOW);
    expect(((await approveButton()) as HTMLButtonElement).disabled).toBe(true);
    splitting.settle();
    expect(
      await screen.findByText('Split into 2 questions. The AI is drafting their cards.'),
    ).toBeTruthy();
    // The parts arrive with the listener, which drops the question: this device did that.
    // Until then the question is gone but still on screen, and Split stays busy.
    expect(history.get()).toBe('/inbox/q');
    const split = within(offer).getByRole('button', { name: 'Split' });
    expect(split.getAttribute('aria-busy')).toBe('true');
    await user.click(split);
    expect(vi.mocked(splitItem)).toHaveBeenCalledTimes(1);
    snapshot([part('p1', PARTS[0] as string), part('p2', PARTS[1] as string)]);

    await vi.waitFor(() => expect(history.get()).toBe('/inbox/p1'));
    expect(await screen.findByText('What is batching?')).toBeTruthy();
    expect(screen.queryByText('This item was handled on another device.')).toBeNull();
    // The question left the history with the Inbox.
    history.back();
    expect(history.get()).toBe('/inbox');
  });

  it('keeps the question when the draft changed meanwhile, and waits for a connection', async () => {
    const { setOnline } = setup({ inbox: [ready('q', {}, SPLIT)], path: '/inbox/q' });
    vi.mocked(splitItem).mockRejectedValueOnce(new DraftChangedError());

    await userEvent.click(await screen.findByRole('button', { name: 'Split' }));
    expect(
      await findShown('This item changed on another device. Check the new draft.'),
    ).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Split' }).getAttribute('aria-busy')).toBeNull();

    setOnline(false);
    flush();
    expect((screen.getByRole('button', { name: 'Split' }) as HTMLButtonElement).disabled).toBe(
      true,
    );
    expect(screen.getByText('No connection. Splitting needs the internet.')).toBeTruthy();
  });

  it('waits while the capture is being edited, or the AI changes the card', async () => {
    setup({ inbox: [ready('q', {}, SPLIT)], path: '/inbox/q' });
    const user = userEvent.setup();
    AI.refine.mockImplementation(() => new Promise(() => {}));
    const split = () => screen.getByRole('button', { name: 'Split' }) as HTMLButtonElement;

    // Splitting would lose the capture text the learner is changing.
    await user.click(await screen.findByRole('button', { name: 'Edit' }));
    expect(split().disabled).toBe(true);
    const offer = screen.getByRole('region', { name: OFFER });
    expect(within(offer).getByText('Save or cancel the edit first.')).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(split().disabled).toBe(false);

    // A change sent this moment, before the screen shows it, also stops a split.
    await user.type(screen.getByRole('textbox', { name: /Ask about this card/ }), 'Shorter');
    fireEvent.click(screen.getByRole('button', { name: 'Change the card' }));
    fireEvent.click(split());
    expect(vi.mocked(splitItem)).not.toHaveBeenCalled();
    flush();
    expect(split().disabled).toBe(true);
  });

  it('offers no split for a question that asks one thing', async () => {
    setup({ inbox: [ready('q', {}, { ...SPLIT, split: undefined })], path: '/inbox/q' });
    expect(await screen.findByRole('heading', { name: QUESTION.question })).toBeTruthy();
    expect(screen.queryByText(OFFER)).toBeNull();
  });
});
