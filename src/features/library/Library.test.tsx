import { createRouter, memoryHistory } from '@solidjs/router';
import { fireEvent, screen, within } from '@testing-library/dom';
import userEvent from '@testing-library/user-event';
import { createMemo, createSignal, flush, Loading } from 'solid-js';
import { attribution } from 'solid-js/attribution';
import { afterEach, beforeAll, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import type { AiClient } from '~/ai/client';
import { itemsCardsStream } from '~/data/cards';
import {
  archiveItem,
  changeLevel,
  discardItem,
  itemStream,
  libraryStream,
  restoreItem,
  setTopics,
  updateContent,
} from '~/data/items';
import type { Source } from '~/data/live';
import { type Card, type Item, itemContent, type Topic } from '~/data/schemas';
import type { UserStore } from '~/data/store';
import type { Proposal } from '~/domain/content';
import { NEW_DRAFT } from '~/domain/draft';
import { createSchedulers } from '~/domain/scheduler';
import { DEFAULT_SETTINGS } from '~/domain/settings';
import { ENGLISH } from '~/domain/topics';
import { AppContext, type AppServices } from '~/features/context';
import { LET_GO_AFTER_MS, LibraryProvider, PAGE_SIZE } from '~/features/library-session';
import type { DevicePrefs, VoiceInput } from '~/platform';
import { card, minutes, NOW } from '~/test/cards';
import { GRAMMAR, QUESTION, VOCAB } from '~/test/content';
import { noCopies, noItems } from '~/test/device';
import { blurWhenDisabled } from '~/test/focus';
import { renderTest } from '~/test/render';
import { createFakeVoice, noVoice } from '~/test/voice';
import { ToastRegion } from '~/ui';
import { Library } from './Library';
import styles from './Library.module.css';
import { LibraryItem } from './LibraryItem';

vi.mock('~/data/items', async (original) => ({
  ...(await original<typeof import('~/data/items')>()),
  archiveItem: vi.fn(),
  changeLevel: vi.fn(),
  discardItem: vi.fn(),
  itemStream: vi.fn(),
  libraryStream: vi.fn(),
  restoreItem: vi.fn(),
  setTopics: vi.fn(),
  updateContent: vi.fn(),
}));
vi.mock('~/data/cards', async (original) => ({
  ...(await original<typeof import('~/data/cards')>()),
  itemsCardsStream: vi.fn(),
}));

const schedulers = createSchedulers();
beforeAll(() => schedulers.ready());

const STORE = {} as UserStore;
const TOPICS: Topic[] = [
  ENGLISH,
  { id: 'list-travel', name: 'Travel' },
  { id: 'list-work', name: 'Work' },
];
const DAY = 24 * 60;
/** What a word's row says: its translations, in the order of the learner's languages. */
const MEANING = 'sinchkov · дотошный';

/** An approved vocab item, `age` minutes old, so a list of them is newest first. */
function approved(id: string, age = 0, change: Partial<Item> = {}): Item {
  return {
    id,
    kind: 'vocab',
    lang: 'en',
    text: `text of ${id}`,
    source: 'text',
    context: {},
    topicIds: [],
    status: 'active',
    draft: NEW_DRAFT,
    content: { ...VOCAB, term: id },
    contentVersion: 1,
    level: 'master',
    parentId: null,
    siblingKey: id,
    createdAt: minutes(-age),
    updatedAt: NOW,
    approvedAt: NOW,
    ...change,
  } as Item;
}

/** `count` approved items named `w1`, `w2`… newest first. */
const many = (count: number) =>
  Array.from({ length: count }, (_, index) => approved(`w${index + 1}`, index));

/** A card of an item, due `days` from now. */
function cardOf(itemId: string, template: Card['template'], days: number, change = {}): Card {
  return {
    ...card(`${itemId}-${template}`, { due: minutes(days * DAY) }),
    itemId,
    template,
    ...change,
  };
}

/**
 * What the mocked listeners follow, as the server would hold it. A listener sends its first
 * snapshot once `ready` settles, and a new one after every {@link change}.
 */
const db = {
  items: [] as Item[],
  cards: [] as Card[],
  ready: Promise.resolve(),
  listeners: new Set<() => void>(),
};

function change(update: { items?: Item[]; cards?: Card[] }) {
  Object.assign(db, update);
  for (const listener of db.listeners) listener();
  flush();
}

function follow<T>(read: () => T, ready = db.ready): Source<T> {
  return (next) => {
    let open = true;
    const push = () => next(read());
    void ready.then(() => {
      if (!open) return;
      db.listeners.add(push);
      push();
    });
    return () => {
      open = false;
      db.listeners.delete(push);
    };
  };
}

const newestFirst = (a: Item, b: Item) => b.createdAt.getTime() - a.createdAt.getTime();

/** A page of a status as the server holds it. */
function pageOf(status: Item['status'], count: number | 'all') {
  const all = db.items.filter((item) => item.status === status).sort(newestFirst);
  const items = count === 'all' ? all : all.slice(0, count);
  return { items, read: items.length, more: items.length < all.length };
}

/** A promise the test settles itself, to look at the screen while something waits. */
function deferred() {
  let settle = () => {};
  let fail = (_error: unknown) => {};
  const promise = new Promise<void>((resolve, reject) => {
    settle = resolve;
    fail = reject;
  });
  return { promise, settle, fail };
}

interface Start {
  path?: string;
  items?: Item[];
  cards?: Card[];
  inbox?: Item[];
  topics?: Topic[];
  /** Settles when the topics listener first reports; until then, reading the topics waits. */
  topicsReady?: Promise<void>;
  /** Voice input; without it no field has a microphone, as in jsdom. */
  voice?: VoiceInput;
}

function setup(start: Start = {}) {
  db.items = start.items ?? [];
  db.cards = start.cards ?? [];
  const [online, setOnline] = createSignal(true);
  const [topics, setTopicsList] = createSignal(start.topics ?? TOPICS);
  const history = memoryHistory(start.path ?? '/library');
  const Router = createRouter({
    history,
    routes: [
      { path: '/library', component: Library },
      { path: '/library/:id', component: LibraryItem },
      { path: '/inbox', component: () => <p>Inbox screen</p> },
      { path: '/inbox/:id', component: () => <p>Inbox item screen</p> },
    ],
  });
  const view = renderTest(() => {
    const ready = start.topicsReady;
    const listed = ready
      ? createMemo(async () => {
          const list = topics();
          await ready;
          return list;
        })
      : topics;
    const app: AppServices = {
      account: () => ({ uid: 'u1', name: 'Kim', email: null, photoUrl: null }),
      store: STORE,
      copies: noCopies(),
      now: () => NOW,
      clock: () => NOW,
      online,
      prefs: {
        voices: () => ({ us: undefined, uk: undefined }),
        setVoice: () => {},
      } as DevicePrefs,
      ai: {} as AiClient,
      voice: start.voice ?? noVoice,
      settings: () => DEFAULT_SETTINGS,
      showTheme: () => {},
      topics: listed,
      inbox: () => start.inbox ?? [],
      practice: {
        due: () => [],
        fresh: () => [],
        items: noItems(),
        schedulers: () => schedulers,
      },
      synced: () => true,
      whenSynced: () => true,
      keeps: () => true,
      save: async () => true,
      signOut: async () => {},
    };
    return (
      <AppContext value={app}>
        <LibraryProvider>
          <Router>
            {(route) => (
              <>
                <nav aria-label="Main">
                  <a href="/library">Library</a>
                </nav>
                <Loading>{route.children}</Loading>
              </>
            )}
          </Router>
        </LibraryProvider>
        <ToastRegion />
      </AppContext>
    );
  });
  const goOffline = () => {
    setOnline(false);
    flush();
  };
  const goOnline = () => {
    setOnline(true);
    flush();
  };
  /** The topics listener reports the learner's topics. */
  const reportTopics = (list: Topic[]) => {
    setTopicsList(list);
    flush();
  };
  return { history, goOffline, goOnline, reportTopics, unmount: view.unmount };
}

const list = () => screen.findByRole('list', { name: 'Library items' });
/** Each row as it reads: its kind, its title, what the card says, then its values. */
const rowTexts = async () =>
  within(await list())
    .getAllByRole('link')
    .map((link) => {
      const [kind, title, says, values] = Array.from(link.children);
      return [kind, title, says, ...Array.from(values?.children ?? [])].map(
        (part) => part?.textContent,
      );
    });
const rowTitles = async () => (await rowTexts()).map(([, title]) => title);
/** The row of an item, by its title. */
const rowOf = async (title: string) => {
  const row = (await screen.findByText(title, { selector: 'a > span' })).closest('a');
  if (row === null) throw new Error(`No row "${title}"`);
  return row;
};
/** Text on screen, not its copy in the screen reader's live region. */
const findShown = (text: string) =>
  screen.findByText(text, { ignore: '.visually-hidden, script, style' });
const searchField = () => screen.findByRole('textbox', { name: 'Search the Library' });
const chip = (name: string) => screen.getByRole('button', { name });
/** The chips chosen in a group of filters, such as "Kind". */
const chosen = (group: string) =>
  within(screen.getByRole('group', { name: group }))
    .getAllByRole('button')
    .filter((each) => each.getAttribute('aria-pressed') === 'true')
    .map((each) => each.textContent);
const chooseState = (name: 'Active' | 'Archived') =>
  userEvent.click(screen.getByRole('radio', { name }));
const pressKey = (key: string, init: KeyboardEventInit = {}, target: EventTarget = document.body) =>
  target.dispatchEvent(
    new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...init }),
  );
/** The limits the Library's page listeners were opened with, in order. */
const pageLimits = () =>
  vi.mocked(libraryStream).mock.calls.map(([, status, count]) => [status, count]);
/** Fake timers stand in for the time before the Library lets go of what it follows. */
const waiting = () => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  return userEvent.setup({ delay: null });
};
/** Lets the page listeners report each listener they close, by its limit. */
function closingPages(): (number | 'all')[] {
  const closed: (number | 'all')[] = [];
  vi.mocked(libraryStream).mockImplementation((_store, status, count) => {
    const source = follow(() => pageOf(status, count));
    return (next, fail) => {
      const stop = source(next, fail);
      return () => {
        closed.push(count);
        stop();
      };
    };
  });
  return closed;
}

beforeEach(() => {
  vi.resetAllMocks();
  db.ready = Promise.resolve();
  db.listeners.clear();
  vi.mocked(libraryStream).mockImplementation((_store, status, count) =>
    follow(() => pageOf(status, count)),
  );
  vi.mocked(itemStream).mockImplementation((_store, itemId) =>
    follow(() => db.items.find((item) => item.id === itemId) ?? null),
  );
  vi.mocked(itemsCardsStream).mockImplementation((_store, itemIds) =>
    follow(() => db.cards.filter((each) => itemIds.includes(each.itemId))),
  );
  vi.mocked(archiveItem).mockResolvedValue();
  vi.mocked(changeLevel).mockResolvedValue();
  vi.mocked(discardItem).mockResolvedValue();
  vi.mocked(restoreItem).mockResolvedValue();
  vi.mocked(setTopics).mockResolvedValue();
  // As stored: it returns the content it replaced.
  vi.mocked(updateContent).mockImplementation(async (_store, itemId) => {
    const stored = db.items.find((each) => each.id === itemId);
    return stored ? itemContent(stored) : null;
  });
});

afterEach(() => {
  vi.useRealTimers();
});

describe('Library list', () => {
  it('shows a skeleton while the Library loads, then says where cards come from', async () => {
    const { promise, settle } = deferred();
    db.ready = promise;
    setup({ inbox: [approved('waiting', 0, { status: 'inbox', approvedAt: null })] });

    expect(await screen.findByText('Loading')).toBeTruthy();
    expect(document.querySelector('[aria-busy="true"]')).not.toBeNull();

    settle();
    expect(await screen.findByText('Your Library is empty.')).toBeTruthy();
    expect(screen.getByText('Approved cards appear here.')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Open Inbox' }).getAttribute('href')).toBe('/inbox');
  });

  it('leaves out Open Inbox when the Inbox is empty too', async () => {
    setup();
    expect(await screen.findByText('Approved cards appear here.')).toBeTruthy();
    expect(screen.queryByRole('link', { name: 'Open Inbox' })).toBeNull();
  });

  it('shows each item newest first, with its kind, level and when it is next due', async () => {
    const { history } = setup({
      items: [
        approved('regard', 3),
        approved('stateless', 1, { kind: 'question', content: QUESTION, level: 'recognize' }),
        approved('conditional', 2, { kind: 'grammar', content: GRAMMAR }),
        approved('put off', 4),
        approved('archived', 0, { status: 'archived' }),
      ],
      cards: [
        cardOf('regard', 'recognize', 5),
        // The soonest card counts.
        cardOf('regard', 'recall', 1),
        cardOf('stateless', 'answer', 0, { fsrs: card('x', { fresh: true }).fsrs }),
        cardOf('conditional', 'apply', -1),
        // A suspended card is not in practice.
        cardOf('put off', 'recall', 2, { suspended: true }),
        cardOf('put off', 'recognize', 40),
      ],
    });

    await vi.waitFor(async () =>
      expect(await rowTexts()).toEqual([
        ['Question', QUESTION.question, QUESTION.summary, 'Recognize', 'New'],
        ['Grammar', 'Third conditional', GRAMMAR.pattern, 'Master', 'Due now'],
        ['Word or phrase', 'regard', MEANING, 'Master', 'Due tomorrow'],
        ['Word or phrase', 'put off', MEANING, 'Master', 'Due in 1 month'],
      ]),
    );

    await userEvent.click(await rowOf('regard'));
    expect(history.get()).toBe('/library/regard');
  });

  it('searches the term, the meaning and translations, without case or accents', async () => {
    const { history } = setup({
      items: [
        approved('café', 1),
        approved('regard', 2, {
          content: {
            ...VOCAB,
            term: 'regard',
            senses: [
              {
                partOfSpeech: 'verb',
                definition: 'To think of in a particular way.',
                translations: { uz: { text: 'hisoblamoq' } },
              },
            ],
          },
        }),
        approved('stateless', 3, { kind: 'question', content: QUESTION }),
      ],
    });
    const field = await searchField();

    await userEvent.type(field, 'CAFE');
    expect(await rowTitles()).toEqual(['café']);

    await userEvent.clear(field);
    await userEvent.type(field, 'hisob');
    expect(await rowTitles()).toEqual(['regard']);

    // Every word must be found, anywhere in the item.
    await userEvent.clear(field);
    await userEvent.type(field, 'server keeps');
    expect(await rowTitles()).toEqual([QUESTION.question]);

    // Escape clears the search; in the empty field, it is left to what is around it.
    await userEvent.keyboard('{Escape}');
    await vi.waitFor(async () => expect(await rowTitles()).toHaveLength(3));
    expect(history.get()).toBe('/library');
    expect(pressKey('Escape', {}, field)).toBe(true);
  });

  it('writes the search to the address once typing pauses, or at once when focus leaves', async () => {
    const { history } = setup({ items: [approved('regard')] });
    const field = await searchField();
    const writes = vi.spyOn(history, 'set');

    await userEvent.type(field, 'reg');
    expect(history.get()).toBe('/library');
    // One write for the whole word, replacing the entry: Back leaves the Library.
    await vi.waitFor(() => expect(history.get()).toBe('/library?q=reg'));
    expect(writes.mock.calls.map(([change]) => change.replace)).toEqual([true]);

    await userEvent.type(field, 'a');
    await userEvent.tab();
    expect(history.get()).toBe('/library?q=rega');
  });

  it('keeps a search on its way out of the next screen’s address', async () => {
    const { history } = setup({ items: [approved('regard')] });
    const field = await searchField();
    await userEvent.type(field, 'reg');

    // Another screen opens with focus still in the field, as Back or a shortcut can do.
    history.set({ value: '/library/regard' });
    expect(await screen.findByRole('heading', { name: 'regard' })).toBeTruthy();
    // Chrome then tells the field, now gone, that it lost focus.
    field.dispatchEvent(new FocusEvent('blur'));
    await new Promise((resolve) => setTimeout(resolve, 0));
    flush();

    expect(history.get()).toBe('/library/regard');
  });

  it('takes the search from the address when another link leads to the Library', async () => {
    setup({ path: '/library?q=w1&kind=vocab', items: many(12) });
    expect(await rowTitles()).toEqual(['w1', 'w10', 'w11', 'w12']);

    await userEvent.click(screen.getByRole('link', { name: 'Library' }));

    await vi.waitFor(async () => expect(await rowTitles()).toHaveLength(12));
    expect(((await searchField()) as HTMLInputElement).value).toBe('');
    expect(chosen('Kind')).toEqual([]);
  });

  it('takes the search from the address on Back, also one the field wrote before', async () => {
    const { history } = setup({ items: many(12) });
    const field = (await searchField()) as HTMLInputElement;
    await userEvent.type(field, 'w1');
    await vi.waitFor(() => expect(history.get()).toBe('/library?q=w1'));

    // A link brings the Library with another search, in a new entry.
    history.set({ value: '/library?q=w2' });
    await vi.waitFor(() => expect(field.value).toBe('w2'));

    history.back();
    await vi.waitFor(() => expect(field.value).toBe('w1'));
    expect(await rowTitles()).toEqual(['w1', 'w10', 'w11', 'w12']);
  });

  it('keeps what is typed while the search it wrote reaches the address', async () => {
    const { history } = setup({ items: many(12) });
    const field = (await searchField()) as HTMLInputElement;
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });

    fireEvent.input(field, { target: { value: 'w1' } });
    flush();
    // The pause ends and the search goes to the address. The learner types the next letter
    // before the address has changed.
    vi.advanceTimersByTime(300);
    fireEvent.input(field, { target: { value: 'w10' } });
    flush();
    expect(field.value).toBe('w10');

    await vi.advanceTimersByTimeAsync(300);
    expect(history.get()).toBe('/library?q=w10');
    expect(field.value).toBe('w10');
  });

  it('says when nothing matches, and shows everything again with one button', async () => {
    const { history } = setup({
      path: '/library?q=zebra&kind=vocab&level=master',
      items: [approved('regard')],
    });

    expect(await findShown('Nothing matches.')).toBeTruthy();
    expect(screen.getByText('Nothing matches.', { selector: '[role="status"]' })).toBeTruthy();
    await userEvent.click(screen.getByRole('button', { name: 'Clear search and filters' }));

    expect(await rowTitles()).toEqual(['regard']);
    expect(history.get()).toBe('/library');
    expect(((await searchField()) as HTMLInputElement).value).toBe('');
  });

  it('clears the filters and keeps the search with Clear filters', async () => {
    const { history } = setup({
      path: '/library?q=reg&level=recognize',
      items: [approved('regard'), approved('put off', 1)],
    });

    expect(await findShown('Nothing matches.')).toBeTruthy();
    await userEvent.click(screen.getByRole('button', { name: 'Clear filters' }));

    expect(await rowTitles()).toEqual(['regard']);
    expect(history.get()).toBe('/library?q=reg');
    expect(document.activeElement).toBe(await searchField());
    // Nothing is left to clear.
    expect(screen.queryByRole('button', { name: 'Clear filters' })).toBeNull();
  });

  it('filters by kind, level and topic, and keeps the filters in the address', async () => {
    const { history, unmount } = setup({
      items: [
        approved('regard', 1, { topicIds: [ENGLISH.id] }),
        approved('put off', 2, { level: 'recognize', topicIds: [ENGLISH.id] }),
        approved('stateless', 3, {
          kind: 'question',
          content: QUESTION,
          topicIds: ['list-work'],
        }),
      ],
    });
    await list();

    await userEvent.click(chip('Word or phrase'));
    expect(await rowTitles()).toEqual(['regard', 'put off']);
    await userEvent.click(chip('Recognize'));
    expect(await rowTitles()).toEqual(['put off']);
    // Pressed again, a chosen chip lets its filter go.
    await userEvent.click(chip('Recognize'));
    await userEvent.click(chip('Word or phrase'));
    await userEvent.click(chip('Work'));
    expect(await rowTitles()).toEqual([QUESTION.question]);
    expect(chosen('Topic')).toEqual(['Work']);
    expect(history.get()).toBe('/library?topic=list-work');

    // A reload reads them from the address.
    unmount();
    setup({ path: '/library?kind=vocab&level=recognize', items: db.items });
    expect(await rowTitles()).toEqual(['put off']);
    expect(chosen('Kind')).toEqual(['Word or phrase']);
    expect(chosen('Level')).toEqual(['Recognize']);
  });

  it('ignores filters in the address that mean nothing', async () => {
    setup({ path: '/library?kind=poem&level=expert&topic=deleted', items: [approved('regard')] });
    expect(await rowTitles()).toEqual(['regard']);
    expect(['Kind', 'Level', 'Topic'].flatMap(chosen)).toEqual([]);
  });

  it('has no topic filter while English is the only topic', async () => {
    setup({
      path: '/library?topic=english',
      items: [
        approved('regard'),
        approved('stateless', 1, { kind: 'question', content: QUESTION }),
      ],
      topics: [ENGLISH],
    });

    // Nothing on screen could take the filter off again, so it does not count.
    expect(await rowTitles()).toEqual(['regard', QUESTION.question]);
    expect(screen.queryByRole('group', { name: 'Topic' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Filters' })).toBeTruthy();
  });

  it('shows archived items only with the Archived filter, discarded ones too', async () => {
    const { history } = setup({
      items: [
        approved('regard', 1),
        approved('old word', 2, { status: 'archived' }),
        approved('dropped', 3, {
          status: 'archived',
          kind: null,
          content: null,
          level: null,
          approvedAt: null,
          text: 'dropped capture',
          draft: { ...NEW_DRAFT, proposal: { kind: 'vocab', content: VOCAB } as Proposal },
        }),
        approved('damaged', 4, { status: 'archived', content: null }),
      ],
    });
    expect(await rowTitles()).toEqual(['regard']);

    await chooseState('Archived');
    expect(history.get()).toBe('/library?state=archived');
    // An archived item has no card in practice, so no due time.
    expect(await rowTexts()).toEqual([
      ['Word or phrase', 'old word', MEANING, 'Master'],
      ['Word or phrase', 'dropped capture', 'Discarded from the Inbox'],
      ['Word or phrase', 'text of damaged', 'Could not be read'],
    ]);

    // Their cards are not read.
    const followed = vi.mocked(itemsCardsStream).mock.calls.flatMap(([, ids]) => ids);
    expect(followed).toEqual(['regard']);

    await chooseState('Active');
    expect(await rowTitles()).toEqual(['regard']);
    expect(history.get()).toBe('/library');
  });

  it('shows one page at a time; Show more adds the next and moves focus to it', async () => {
    setup({ items: many(PAGE_SIZE + 5) });

    expect(await rowTitles()).toHaveLength(PAGE_SIZE);
    await userEvent.click(screen.getByRole('button', { name: 'Show more' }));

    await vi.waitFor(async () => expect(await rowTitles()).toHaveLength(PAGE_SIZE + 5));
    const links = within(await list()).getAllByRole('link');
    await vi.waitFor(() => expect(document.activeElement).toBe(links[PAGE_SIZE]));
    // The last page: nothing more to show.
    expect(screen.queryByRole('button', { name: 'Show more' })).toBeNull();
    // One listener per page length, each read once.
    expect(pageLimits()).toEqual([
      ['active', PAGE_SIZE],
      ['active', PAGE_SIZE * 2],
    ]);

    // Other filters start from one page; the rows shown are kept for each set of filters.
    await userEvent.click(chip('Word or phrase'));
    expect(await rowTitles()).toHaveLength(PAGE_SIZE);
    await userEvent.click(chip('Word or phrase'));
    expect(await rowTitles()).toHaveLength(PAGE_SIZE + 5);
  });

  it('after Show more finds nothing new, keeps focus on the last row, and only there', async () => {
    const vocab = many(PAGE_SIZE);
    const grammar = Array.from({ length: PAGE_SIZE }, (_, n) =>
      approved(`g${n}`, PAGE_SIZE + n, { kind: 'grammar', content: GRAMMAR }),
    );
    setup({ path: '/library?kind=vocab', items: [...vocab, ...grammar] });
    expect(await rowTitles()).toHaveLength(PAGE_SIZE);

    await userEvent.click(screen.getByRole('button', { name: 'Show more' }));
    await vi.waitFor(() => expect(screen.queryByRole('button', { name: 'Show more' })).toBeNull());
    const links = within(await list()).getAllByRole('link');
    await vi.waitFor(() => expect(document.activeElement).toBe(links.at(-1)));

    // A match that arrives later, from another device, leaves focus where the learner put it.
    const field = await searchField();
    field.focus();
    change({ items: [approved('fresh', -1), ...db.items] });
    await vi.waitFor(async () => expect(await rowTitles()).toHaveLength(PAGE_SIZE + 1));
    expect(document.activeElement).toBe(field);
    // Also when focus is nowhere: Show more moved it once, and that is done.
    field.blur();
    change({ items: [approved('fresher', -2), ...db.items] });
    await vi.waitFor(async () => expect(await rowTitles()).toHaveLength(PAGE_SIZE + 2));
    expect(document.activeElement).toBe(document.body);
  });

  it('does not grow the page for a document that could not be read', async () => {
    vi.mocked(libraryStream).mockImplementation((_store, status, count) =>
      follow(() => {
        const page = pageOf(status, count);
        // w3 is damaged: read, but left out of the page.
        return { ...page, items: page.items.filter((item) => item.id !== 'w3') };
      }),
    );
    setup({ items: many(PAGE_SIZE + 5) });

    expect(await rowTitles()).toHaveLength(PAGE_SIZE - 1);
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(pageLimits()).toEqual([['active', PAGE_SIZE]]);

    await userEvent.click(screen.getByRole('button', { name: 'Show more' }));
    await vi.waitFor(async () => expect(await rowTitles()).toHaveLength(PAGE_SIZE + 4));
    expect(pageLimits()).toEqual([
      ['active', PAGE_SIZE],
      ['active', PAGE_SIZE * 2],
    ]);
  });

  it('leaves focus alone when the learner moves it while Show more loads', async () => {
    const longer = deferred();
    vi.mocked(libraryStream).mockImplementation((_store, status, count) =>
      follow(() => pageOf(status, count), count === PAGE_SIZE ? db.ready : longer.promise),
    );
    setup({ items: many(PAGE_SIZE + 5) });
    expect(await rowTitles()).toHaveLength(PAGE_SIZE);

    await userEvent.click(screen.getByRole('button', { name: 'Show more' }));
    const field = await searchField();
    field.focus();
    longer.settle();

    await vi.waitFor(async () => expect(await rowTitles()).toHaveLength(PAGE_SIZE + 5));
    expect(document.activeElement).toBe(field);
  });

  it('reads the rest of the state once when a search finds too few in the page', async () => {
    const items = many(PAGE_SIZE * 3);
    setup({ path: '/library?q=w75', items });

    expect(await rowTitles()).toEqual(['w75']);
    expect(pageLimits()).toEqual([
      ['active', PAGE_SIZE],
      ['active', 'all'],
    ]);
    // Other searches and new snapshots read nothing more.
    const field = await searchField();
    await userEvent.clear(field);
    await userEvent.type(field, 'w8');
    expect(await rowTitles()).toEqual(['w8', ...Array.from({ length: 10 }, (_, n) => `w8${n}`)]);
    change({ items: [...items] });
    expect(pageLimits()).toHaveLength(2);
  });

  it('follows the rest of the state only while a search needs it', async () => {
    const closed = closingPages();
    const user = waiting();
    const { history } = setup({ path: '/library?q=w75', items: many(PAGE_SIZE * 3) });
    expect(await rowTitles()).toEqual(['w75']);
    const field = await searchField();
    // However long the search is on screen.
    await vi.advanceTimersByTimeAsync(LET_GO_AFTER_MS);
    expect(closed).toEqual([PAGE_SIZE]);

    // Cleared, then another search soon after: nothing is read again.
    await user.click(field);
    await user.keyboard('{Escape}');
    await vi.waitFor(async () => expect(await rowTitles()).toHaveLength(PAGE_SIZE));
    await user.type(field, 'w6');
    await vi.waitFor(async () => expect(await rowTitles()).toHaveLength(11));
    expect(closed).toEqual([PAGE_SIZE]);

    // Cleared for a while: back to one page.
    await user.clear(field);
    await vi.advanceTimersByTimeAsync(LET_GO_AFTER_MS);
    expect(closed).toEqual([PAGE_SIZE, 'all']);
    expect(pageLimits().at(-1)).toEqual(['active', PAGE_SIZE]);
    expect(await rowTitles()).toHaveLength(PAGE_SIZE);

    // Leaving the Library lets go too.
    await user.type(field, 'w75');
    await vi.waitFor(async () => expect(await rowTitles()).toEqual(['w75']));
    history.set({ value: '/inbox' });
    expect(await screen.findByText('Inbox screen')).toBeTruthy();
    await vi.advanceTimersByTimeAsync(LET_GO_AFTER_MS);
    expect(closed).toEqual([PAGE_SIZE, 'all', PAGE_SIZE, 'all']);
  });

  it('keeps the rows on screen while the rest of the state loads, however the search changes', async () => {
    const rest = deferred();
    vi.mocked(libraryStream).mockImplementation((_store, status, count) =>
      follow(() => pageOf(status, count), count === 'all' ? rest.promise : db.ready),
    );
    setup({ items: many(PAGE_SIZE * 3) });
    const field = await searchField();
    await userEvent.type(field, 'w2');
    // w2 and w20 to w29 are in the page; the rest of the state is on its way.
    expect(await rowTitles()).toHaveLength(11);

    await userEvent.type(field, '5');
    await vi.waitFor(async () => expect(await rowTitles()).toEqual(['w25']));
    expect(screen.queryByText('Loading')).toBeNull();

    rest.settle();
    await vi.waitFor(() => expect(document.querySelector('[aria-busy="true"]')).toBeNull());
    expect(await rowTitles()).toEqual(['w25']);
  });

  it('reads nothing again when the learner comes back, and shows the same rows', async () => {
    const user = waiting();
    const { history } = setup({
      path: '/library?kind=vocab',
      items: many(PAGE_SIZE + 5),
      cards: [cardOf('w1', 'recognize', 3)],
    });
    expect(await rowTitles()).toHaveLength(PAGE_SIZE);
    await user.click(screen.getByRole('button', { name: 'Show more' }));
    await vi.waitFor(async () => expect(await rowTitles()).toHaveLength(PAGE_SIZE + 5));

    // However long the item stays open, the filter keeps every item it looked through.
    await user.click(await rowOf('w1'));
    expect(await screen.findByRole('heading', { name: 'w1' })).toBeTruthy();
    await vi.advanceTimersByTimeAsync(LET_GO_AFTER_MS);
    history.back();

    expect(await rowTitles()).toHaveLength(PAGE_SIZE + 5);
    expect(chosen('Kind')).toEqual(['Word or phrase']);
    expect(pageLimits()).toHaveLength(2);
    // The item screen used the row's card listener; the rows' cards came in groups of 30.
    expect(vi.mocked(itemsCardsStream).mock.calls.map(([, ids]) => ids.length)).toEqual([
      PAGE_SIZE,
      5,
    ]);
  });

  it('moves to the search field with /, unless the learner is typing', async () => {
    setup({ items: [approved('regard')] });
    const field = await searchField();

    expect(pressKey('/')).toBe(false);
    expect(document.activeElement).toBe(field);

    // In a field, / is a character.
    expect(pressKey('/', {}, field)).toBe(true);
    (field as HTMLInputElement).blur();
    expect(pressKey('/', { ctrlKey: true })).toBe(true);
    // A held key repeats nothing, and a key something else took stays with it.
    expect(pressKey('/', { repeat: true })).toBe(true);
    document.body.addEventListener('keydown', (event) => event.preventDefault(), { once: true });
    pressKey('/');
    expect(document.activeElement).not.toBe(field);
  });

  it('says when the Library cannot be read, and Try again reads it again', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.mocked(libraryStream).mockImplementationOnce(() => (_next, fail) => {
      queueMicrotask(() => fail(new Error('permission-denied')));
      return () => {};
    });
    setup({ items: [approved('regard')] });

    expect(await screen.findByText('Could not load the Library.')).toBeTruthy();
    expect(error).toHaveBeenCalled();
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));

    expect(await rowTitles()).toEqual(['regard']);
  });
});

describe('Library list: Filters, and an empty Library', () => {
  const toggle = () => screen.getByRole('button', { name: /^Filters/ });
  /** The filters as Filters controls them: phones hide them while it is closed (CSS). */
  const filtersOpen = () =>
    document
      .getElementById(toggle().getAttribute('aria-controls') ?? '')
      ?.hasAttribute('data-open');
  /** The marker by which the page's CSS hides the filters (Library.module.css). */
  const emptyLibrary = () => document.querySelector(`.${styles.empty}`);
  /** Filters takes up room on the page, as on a phone; `when` decides, as the CSS would. */
  const shownOnPhone = (when: () => boolean = () => true) =>
    vi
      .spyOn(toggle(), 'getClientRects')
      .mockImplementation(() => (when() ? [new DOMRect()] : []) as unknown as DOMRectList);
  /** A capture discarded from the Inbox: archived, never approved. */
  const discarded = (id: string) =>
    approved(id, 0, {
      status: 'archived',
      kind: null,
      content: null,
      level: null,
      approvedAt: null,
    });

  it('opens and closes the filters, and says how many are chosen', async () => {
    const { history } = setup({ items: [approved('regard')] });
    await list();
    expect(toggle()).toBe(screen.getByRole('button', { name: 'Filters' }));
    expect(toggle().getAttribute('aria-expanded')).toBe('false');
    expect(filtersOpen()).toBe(false);

    await userEvent.click(toggle());
    expect(toggle().getAttribute('aria-expanded')).toBe('true');
    expect(filtersOpen()).toBe(true);
    await userEvent.click(chip('Grammar'));
    await chooseState('Archived');
    expect(toggle()).toBe(screen.getByRole('button', { name: 'Filters, 2 chosen' }));
    expect(history.get()).toBe('/library?kind=grammar&state=archived');

    await userEvent.click(toggle());
    expect(filtersOpen()).toBe(false);

    // Clearing the last filter leaves the chips open where the learner is choosing.
    await userEvent.click(toggle());
    await userEvent.click(chip('Grammar'));
    await chooseState('Active');
    expect(history.get()).toBe('/library');
    expect(toggle()).toBe(screen.getByRole('button', { name: 'Filters' }));
    expect(filtersOpen()).toBe(true);
  });

  it('opens the filters when the address chooses one, not for a search or a deleted topic', async () => {
    const first = setup({ path: '/library?q=regard', items: [approved('regard')] });
    await list();
    expect(filtersOpen()).toBe(false);
    first.unmount();

    const second = setup({ path: '/library?topic=deleted', items: [approved('regard')] });
    await list();
    expect(filtersOpen()).toBe(false);
    expect(toggle()).toBe(screen.getByRole('button', { name: 'Filters' }));
    second.unmount();

    setup({ path: '/library?level=master', items: [approved('regard')] });
    await list();
    expect(filtersOpen()).toBe(true);
    expect(toggle()).toBe(screen.getByRole('button', { name: 'Filters, 1 chosen' }));
  });

  it('opens the filters the address chooses while the topics still load', async () => {
    const topics = deferred();
    setup({
      path: '/library?topic=english',
      items: [
        approved('regard', 0, { topicIds: [ENGLISH.id] }),
        approved('stateless', 1, { kind: 'question', content: QUESTION }),
      ],
      topicsReady: topics.promise,
    });
    topics.settle();

    expect(await rowTitles()).toEqual(['regard']);
    expect(filtersOpen()).toBe(true);
    expect(chosen('Topic')).toEqual(['English']);
  });

  it('opens the filters in the same update as the address that chooses one', async () => {
    const { history } = setup({ items: [approved('regard'), approved('put off', 1)] });
    await list();
    // Solid's attribution engine, on in the dev server, reports a screen that shows the new
    // address beside a stale open state for one update (EFFECT_RELAY_TEAR).
    const release = attribution.enable({ log: false });
    onTestFinished(release);
    const tears: string[] = [];
    const warn = vi.spyOn(console, 'warn').mockImplementation((...args: unknown[]) => {
      if (String(args[0]).includes('EFFECT_RELAY_TEAR')) tears.push(String(args[0]));
    });
    onTestFinished(() => warn.mockRestore());

    history.set({ value: '/library?level=master' });
    flush();

    expect(toggle()).toBe(screen.getByRole('button', { name: 'Filters, 1 chosen' }));
    expect(filtersOpen()).toBe(true);
    expect(tears).toEqual([]);
  });

  it('after Clear search, focus goes to the search field, or to Filters where it shows', async () => {
    setup({ path: '/library?q=zebra', items: [approved('regard')] });
    await userEvent.click(await screen.findByRole('button', { name: 'Clear search' }));
    expect(await rowTitles()).toEqual(['regard']);
    expect(document.activeElement).toBe(await searchField());

    // On a phone the field would open the keyboard; Filters is beside it.
    (await searchField()).blur();
    shownOnPhone();
    await userEvent.type(await searchField(), 'zebra');
    await userEvent.click(await screen.findByRole('button', { name: 'Clear search' }));
    expect(await rowTitles()).toEqual(['regard']);
    expect(document.activeElement).toBe(toggle());
  });

  it('after Clear search into an empty Library, focus goes to the field, as Filters hides', async () => {
    setup({ path: '/library?q=zebra' });
    await screen.findByRole('button', { name: 'Clear search' });
    shownOnPhone(() => emptyLibrary() === null);
    await userEvent.click(screen.getByRole('button', { name: 'Clear search' }));

    expect(await screen.findByText('Your Library is empty.')).toBeTruthy();
    await vi.waitFor(async () => expect(document.activeElement).toBe(await searchField()));
  });

  it('hides the filters in an empty Library, and leads to archived cards when only they are left', async () => {
    const { unmount } = setup();
    expect(await screen.findByText('Your Library is empty.')).toBeTruthy();
    expect(emptyLibrary()).not.toBeNull();
    unmount();

    const { history } = setup({ items: [approved('old word', 0, { status: 'archived' })] });
    expect(await findShown('No active items.')).toBeTruthy();
    expect(screen.getByText('No active items.', { selector: '[role="status"]' })).toBeTruthy();
    expect(emptyLibrary()).toBeNull();
    shownOnPhone();
    await userEvent.click(screen.getByRole('button', { name: 'Show archived' }));

    expect(await rowTitles()).toEqual(['old word']);
    expect(history.get()).toBe('/library?state=archived');
    // On a phone, the filters open to show the one chosen, and focus goes to Filters.
    expect(filtersOpen()).toBe(true);
    expect(document.activeElement).toBe(toggle());
  });

  it('leads to the Inbox when only discarded captures are archived, and keeps the filters for them', async () => {
    setup({ items: [discarded('dropped')], inbox: [approved('waiting', 0, { status: 'inbox' })] });
    expect(await screen.findByText('Your Library is empty.')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Open Inbox' })).toBeTruthy();
    expect(screen.queryByText('No active items.')).toBeNull();
    // The discarded capture is under Archived, where it can go back to the Inbox.
    expect(emptyLibrary()).toBeNull();
  });

  it('shows the active list as usual when the archived items cannot be read', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.mocked(libraryStream).mockImplementation((_store, status, count) =>
      status === 'archived'
        ? (_next, fail) => {
            queueMicrotask(() => fail(new Error('permission-denied')));
            return () => {};
          }
        : follow(() => pageOf(status, count)),
    );
    setup();

    expect(await screen.findByText('Your Library is empty.')).toBeTruthy();
    expect(screen.queryByText('Could not load the Library.')).toBeNull();
    // Archived may hold cards: the filters stay, and Archived says what failed when chosen.
    expect(emptyLibrary()).toBeNull();
    expect(screen.queryByText('No active items.')).toBeNull();
  });
});

describe('Library: without a connection', () => {
  const NEEDS_CONNECTION = 'This needs a connection.';
  const REST = 'The rest of the Library needs a connection.';
  const loading = () => document.querySelector('[aria-busy="true"]');
  const showMore = () => screen.queryByRole('button', { name: 'Show more' });

  /** The connection drops: listeners opened from now on answer once it is back. */
  function dropConnection({ goOffline, goOnline }: ReturnType<typeof setup>) {
    const back = deferred();
    db.ready = back.promise;
    goOffline();
    return () => {
      goOnline();
      back.settle();
    };
  }

  it('shows the rows it has, and says that older ones need a connection', async () => {
    const app = setup({ items: many(70) });
    await list();
    await userEvent.click(await screen.findByRole('button', { name: 'Show more' }));
    await vi.waitFor(async () => expect(await rowTitles()).toHaveLength(60));
    const reconnect = dropConnection(app);

    expect(await rowTitles()).toHaveLength(60);
    expect(showMore()).toBeNull();
    expect(screen.getByText(REST)).toBeTruthy();

    reconnect();
    flush();
    expect(screen.queryByText(REST)).toBeNull();
    await userEvent.click(showMore() as HTMLElement);
    await vi.waitFor(async () => expect(await rowTitles()).toHaveLength(70));
  });

  it('searches what it has, and never says that nothing matches while it cannot know', async () => {
    const app = setup({ items: many(40) });
    await list();
    const reconnect = dropConnection(app);

    const field = await searchField();
    await userEvent.type(field, 'w12');
    expect(await rowTitles()).toEqual(['w12']);
    expect(screen.getByText(REST)).toBeTruthy();
    expect(loading()).toBeNull();

    // The only match is older than the rows this device has.
    await userEvent.clear(field);
    await userEvent.type(field, 'w35');
    expect(await findShown('Nothing matches on this device.')).toBeTruthy();
    expect(screen.getByRole('status').textContent).toBe(`Nothing matches on this device. ${REST}`);
    expect(screen.queryByText('Nothing matches.')).toBeNull();

    reconnect();
    await vi.waitFor(async () => expect(await rowTitles()).toEqual(['w35']));
    expect(screen.queryByText(REST)).toBeNull();
  });

  it('says that a list or an item this device has not seen needs one', async () => {
    const archived = approved('old', 0, { status: 'archived' });
    const app = setup({ items: [approved('regard'), archived] });
    await list();
    const reconnect = dropConnection(app);

    await chooseState('Archived');
    expect(await screen.findByText(NEEDS_CONNECTION)).toBeTruthy();
    app.history.set({ value: '/library/old' });
    expect(await screen.findByText('Loading')).toBeTruthy();
    expect(await screen.findByText(NEEDS_CONNECTION)).toBeTruthy();

    reconnect();
    expect(await screen.findByRole('heading', { name: 'old' })).toBeTruthy();
    expect(screen.queryByText(NEEDS_CONNECTION)).toBeNull();
  });

  it('shows an item from the list, and that its next reviews need one', async () => {
    const cards = [cardOf('regard', 'recognize', 2)];
    vi.mocked(itemsCardsStream).mockReturnValue(() => () => {});
    const app = setup({ items: [approved('regard')], cards });
    const row = await rowOf('regard');
    dropConnection(app);

    // Nothing in the row stands for when the item is due: no bar that never ends.
    const values = () => Array.from(row.children[3]?.children ?? [], (part) => part.innerHTML);
    expect(values()).toEqual(['Master', '']);
    await userEvent.click(row);
    expect(await screen.findByRole('heading', { name: 'regard' })).toBeTruthy();
    const next = screen.getByRole('region', { name: 'Next review' });
    expect(within(next).getByText('Needs a connection.')).toBeTruthy();
  });

  it('reads the Library again by itself when it failed and the connection is back', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.mocked(libraryStream).mockImplementationOnce(() => (_next, fail) => {
      queueMicrotask(() => fail(new Error('unavailable')));
      return () => {};
    });
    const { goOffline, goOnline } = setup({ items: [approved('regard')] });
    goOffline();
    expect(await screen.findByText(NEEDS_CONNECTION)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull();

    goOnline();
    expect(await rowTitles()).toEqual(['regard']);
  });
});

describe('Library item: Archive and Restore toasts', () => {
  it('takes away the toast of the last Archive or Restore, whose Undo is stale', async () => {
    setup({ path: '/library/regard', items: [approved('regard')] });
    await userEvent.click(await screen.findByRole('button', { name: 'Archive' }));
    expect(await screen.findByText('Item archived.')).toBeTruthy();

    await userEvent.click(screen.getByRole('button', { name: 'Restore' }));
    expect(await screen.findByText('Item restored.')).toBeTruthy();
    await vi.waitFor(() => expect(screen.queryByText('Item archived.')).toBeNull());

    await userEvent.click(screen.getByRole('button', { name: 'Archive' }));
    expect(await screen.findByText('Item archived.')).toBeTruthy();
    await vi.waitFor(() => expect(screen.queryByText('Item restored.')).toBeNull());

    // Also after the learner left the item and came back. (The mocked write stores nothing,
    // so the item shows as active again.)
    await userEvent.click(screen.getByRole('link', { name: 'Library' }));
    await userEvent.click(await rowOf('regard'));
    await userEvent.click(await screen.findByRole('button', { name: 'Archive' }));
    await vi.waitFor(() => expect(screen.getAllByText('Item archived.')).toHaveLength(1));
    expect(screen.getAllByRole('button', { name: 'Undo' })).toHaveLength(1);
  });
});

describe('Library item', () => {
  const regard = () =>
    approved('regard', 0, {
      topicIds: [ENGLISH.id],
      content: { ...VOCAB, term: 'regard' },
    });
  const regardCards = [
    cardOf('regard', 'recognize', 12),
    cardOf('regard', 'recall', 1, { fsrs: { ...card('x').fsrs, state: 1, dueAt: minutes(10) } }),
  ];
  /** When each card comes back, as the panel shows it: `[card, when]`. */
  const reviews = () => {
    const rows = screen.getByRole('region', { name: 'Next review' }).querySelectorAll('dl > div');
    return Array.from(rows, (row) => Array.from(row.children, (part) => part.textContent));
  };
  const topicNames = () =>
    within(screen.getByRole('list', { name: 'Topics' }))
      .getAllByRole('listitem')
      .map((topic) => topic.textContent);
  const radio = (name: string) => screen.getByRole('radio', { name }) as HTMLInputElement;
  const button = (name: string) => screen.getByRole('button', { name }) as HTMLButtonElement;
  /** A study question: the one kind with topics to choose. */
  const stateless = (topicIds: string[]) =>
    approved('stateless', 0, { kind: 'question', content: QUESTION, topicIds });
  /** Opens the topics of the question on screen. */
  const openTopics = async () => {
    await userEvent.click(await screen.findByRole('button', { name: 'Change topics' }));
    const sheet = await screen.findByRole('dialog', { name: 'Topics' });
    return (name: string) => within(sheet).getByRole('button', { name }) as HTMLButtonElement;
  };

  it('shows the card, each card’s state in words, its level and its topics', async () => {
    setup({ path: '/library/regard', items: [regard()], cards: regardCards });

    expect(await screen.findByRole('heading', { level: 2, name: 'regard' })).toBeTruthy();
    expect(screen.getByText('Word or phrase')).toBeTruthy();
    await vi.waitFor(() =>
      expect(reviews()).toEqual([
        ['Word to meaning', 'In 12 days'],
        ['Meaning to word', 'Learning'],
      ]),
    );
    expect(radio('Master').checked).toBe(true);
    // A word is always English, so its topic cannot be changed.
    expect(topicNames()).toEqual(['English']);
    expect(screen.queryByRole('button', { name: 'Change topics' })).toBeNull();
    // The card view as in the Inbox, with its pronunciation.
    expect(screen.getByRole('list', { name: 'Pronunciation' })).toBeTruthy();
  });

  it('explains a card that the level pauses', async () => {
    setup({
      path: '/library/regard',
      items: [{ ...regard(), level: 'recognize' }],
      cards: regardCards.map((each) => ({ ...each, suspended: each.template === 'recall' })),
    });

    await vi.waitFor(() =>
      expect(reviews().map(([, when]) => when)).toEqual(['In 12 days', 'Paused']),
    );
    expect(
      screen.getByRole('button', {
        name: 'About paused cards',
        description: /^The Recognize level does not practise every card\./,
      }),
    ).toBeTruthy();
  });

  it('changes the level at once and saves the last choice; later changes elsewhere show', async () => {
    const write = deferred();
    vi.mocked(changeLevel).mockReturnValueOnce(write.promise);
    setup({ path: '/library/regard', items: [regard()], cards: regardCards });
    await screen.findByRole('heading', { name: 'regard' });

    await userEvent.click(radio('Recognize'));
    expect(radio('Recognize').checked).toBe(true);
    expect(vi.mocked(changeLevel)).toHaveBeenCalledWith(
      STORE,
      'regard',
      'recognize',
      DEFAULT_SETTINGS.retention,
      schedulers,
      NOW,
    );
    // Two more changes while it saves: only the last one is saved next.
    await userEvent.click(radio('Master'));
    await userEvent.click(radio('Recognize'));
    write.settle();
    await vi.waitFor(() => expect(vi.mocked(changeLevel)).toHaveBeenCalledTimes(2));
    expect(vi.mocked(changeLevel).mock.calls.map((call) => call[2])).toEqual([
      'recognize',
      'recognize',
    ]);
    // Until the item's listener reports the change, the choice stays on screen.
    expect(radio('Recognize').checked).toBe(true);
    change({ items: [{ ...regard(), level: 'recognize' }] });
    expect(radio('Recognize').checked).toBe(true);

    // Another device changes it back.
    change({ items: [{ ...regard(), level: 'master' }] });
    await vi.waitFor(() => expect(radio('Master').checked).toBe(true));
  });

  it('shows the stored level when a save fails, and drops the choices made meanwhile', async () => {
    const write = deferred();
    vi.mocked(changeLevel).mockReturnValueOnce(write.promise);
    setup({ path: '/library/regard', items: [regard()], cards: regardCards });
    await screen.findByRole('heading', { name: 'regard' });

    await userEvent.click(radio('Recognize'));
    await userEvent.click(radio('Master'));
    await userEvent.click(radio('Recognize'));
    write.fail(new Error('offline'));

    expect(await screen.findByText('Could not save. Try again.')).toBeTruthy();
    await vi.waitFor(() => expect(radio('Master').checked).toBe(true));
    expect(vi.mocked(changeLevel)).toHaveBeenCalledTimes(1);
  });

  it('shows a word as English even when it is stored with other topics', async () => {
    setup({ path: '/library/regard', items: [{ ...regard(), topicIds: ['list-work'] }] });

    expect(await screen.findByText('English')).toBeTruthy();
    expect(screen.queryByText('Work')).toBeNull();
  });

  it('changes the topics of a question in a sheet, to topics on the list', async () => {
    const { reportTopics } = setup({
      path: '/library/stateless',
      items: [stateless(['list-work'])],
    });
    const topic = await openTopics();
    // The sheet opens on the first topic.
    await vi.waitFor(() => expect(document.activeElement).toBe(topic('English')));
    expect(topic('Work').getAttribute('aria-pressed')).toBe('true');
    await userEvent.click(topic('Work'));
    await userEvent.click(topic('Travel'));

    vi.mocked(setTopics).mockRejectedValueOnce(new Error('offline'));
    await userEvent.click(topic('Save'));
    expect(await screen.findByText('Could not save. Try again.')).toBeTruthy();
    expect(screen.getByRole('dialog', { name: 'Topics' })).toBeTruthy();

    await userEvent.click(topic('Save'));
    await vi.waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(vi.mocked(setTopics)).toHaveBeenLastCalledWith(
      STORE,
      'stateless',
      ['list-travel'],
      DEFAULT_SETTINGS.retention,
      schedulers,
      NOW,
    );
    // Shown at once, before the listener reports it.
    expect(screen.getByText('Travel')).toBeTruthy();

    // A topic deleted on another device is neither shown nor saved again.
    change({ items: [stateless(['list-travel'])] });
    reportTopics(TOPICS.filter(({ id }) => id !== 'list-travel'));
    expect(screen.getByText('No topics yet.')).toBeTruthy();
    const again = await openTopics();
    await userEvent.click(again('English'));
    await userEvent.click(again('Save'));
    await vi.waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(vi.mocked(setTopics).mock.lastCall?.[2]).toEqual([ENGLISH.id]);
  });

  it('allows up to 10 topics, and opens on the first one that can be pressed', async () => {
    const own = Array.from({ length: 10 }, (_, n) => ({ id: `list-${n}`, name: `Topic ${n}` }));
    setup({
      path: '/library/stateless',
      topics: [...TOPICS, ...own],
      items: [stateless(own.map((topic) => topic.id))],
    });
    const topic = await openTopics();

    expect(screen.getByText('An item can have up to 10 topics.')).toBeTruthy();
    expect(topic('Travel').disabled).toBe(true);
    await vi.waitFor(() => expect(document.activeElement).toBe(topic('Topic 0')));

    await userEvent.click(topic('Topic 0'));
    expect(topic('Travel').disabled).toBe(false);
    expect(screen.queryByText('An item can have up to 10 topics.')).toBeNull();
  });

  it('archives with Undo, and shows the item as archived at once', async () => {
    vi.mocked(restoreItem).mockRejectedValueOnce(new Error('offline'));
    setup({ path: '/library/regard', items: [regard()], cards: regardCards });
    await userEvent.click(await screen.findByRole('button', { name: 'Archive' }));

    expect(vi.mocked(archiveItem)).toHaveBeenCalledWith(
      STORE,
      'regard',
      DEFAULT_SETTINGS.retention,
      schedulers,
      NOW,
    );
    expect(await screen.findByText('Item archived.')).toBeTruthy();
    expect(button('Restore')).toBeTruthy();
    expect(screen.getByText('This item is archived, so its cards are paused.')).toBeTruthy();

    await userEvent.click(screen.getByRole('button', { name: 'Undo' }));
    await vi.waitFor(() =>
      expect(vi.mocked(restoreItem)).toHaveBeenCalledWith(
        STORE,
        'regard',
        DEFAULT_SETTINGS.retention,
        schedulers,
        NOW,
      ),
    );
    expect(
      await screen.findByText('Could not undo. You can restore the item in the Library.'),
    ).toBeTruthy();
  });

  it('restores an archived item with Undo, and says its cards are paused meanwhile', async () => {
    setup({
      path: '/library/regard',
      items: [{ ...regard(), status: 'archived' }],
      cards: regardCards.map((each) => ({ ...each, suspended: true })),
    });

    expect(await screen.findByText('This item is archived, so its cards are paused.')).toBeTruthy();
    await vi.waitFor(() => expect(reviews().map(([, when]) => when)).toEqual(['Paused', 'Paused']));
    // The archive pauses them, not the level.
    expect(screen.queryByRole('button', { name: 'About paused cards' })).toBeNull();
    await userEvent.click(button('Restore'));

    expect(vi.mocked(restoreItem)).toHaveBeenCalledWith(
      STORE,
      'regard',
      DEFAULT_SETTINGS.retention,
      schedulers,
      NOW,
    );
    expect(await screen.findByText('Item restored.')).toBeTruthy();
    expect(button('Archive')).toBeTruthy();
    await userEvent.click(screen.getByRole('button', { name: 'Undo' }));
    await vi.waitFor(() => expect(vi.mocked(archiveItem)).toHaveBeenCalledTimes(1));
  });

  it('keeps the archive state when saving fails', async () => {
    vi.mocked(archiveItem).mockRejectedValueOnce(new Error('offline'));
    setup({ path: '/library/regard', items: [regard()], cards: regardCards });
    await userEvent.click(await screen.findByRole('button', { name: 'Archive' }));

    expect(await screen.findByText('Could not save. Try again.')).toBeTruthy();
    expect(button('Archive')).toBeTruthy();
    expect(screen.queryByText('Item archived.')).toBeNull();
  });

  it('reads offline, and changes wait for a connection', async () => {
    const { goOffline } = setup({ path: '/library/stateless', items: [stateless([])] });
    await screen.findByRole('heading', { name: QUESTION.question });
    goOffline();

    expect(button('Archive').disabled).toBe(true);
    expect(button('Change topics').disabled).toBe(true);
    expect(radio('Recognize').disabled).toBe(true);
    expect(screen.getByText('Changing this item needs a connection.')).toBeTruthy();
  });

  it('says when stored content cannot be read, and offers Archive', async () => {
    setup({ path: '/library/regard', items: [{ ...regard(), content: null }] });

    expect(await screen.findByText('This card could not be read.')).toBeTruthy();
    await userEvent.click(button('Archive'));
    expect(vi.mocked(archiveItem)).toHaveBeenCalledTimes(1);
  });

  it('says when the item is gone, or in the Inbox, and leads there', async () => {
    const { history } = setup({ path: '/library/missing' });

    expect(await findShown('This item is not in the Library.')).toBeTruthy();
    await vi.waitFor(() =>
      expect(document.activeElement).toBe(screen.getByRole('link', { name: 'Back to Library' })),
    );

    change({ items: [approved('missing', 0, { status: 'inbox', approvedAt: null })] });
    expect(await findShown('This item is in the Inbox.')).toBeTruthy();
    await userEvent.click(screen.getByRole('link', { name: 'Open in Inbox' }));
    expect(history.get()).toBe('/inbox/missing');
  });

  it('moves a discarded item back to the Inbox, with Undo', async () => {
    vi.mocked(discardItem).mockRejectedValueOnce(new Error('offline'));
    const dropped = approved('dropped', 0, {
      status: 'archived',
      kind: null,
      content: null,
      level: null,
      approvedAt: null,
      draft: { ...NEW_DRAFT, proposal: { kind: 'vocab', content: VOCAB } as Proposal },
    });
    setup({ path: '/library/dropped', items: [dropped] });

    expect(await screen.findByText('Discarded from the Inbox. It has no cards.')).toBeTruthy();
    expect(screen.getByRole('heading', { name: VOCAB.term })).toBeTruthy();
    // A second press before the screen shows the first one moves nothing again.
    button('Move back to the Inbox').click();
    button('Move back to the Inbox').click();

    await vi.waitFor(() => expect(vi.mocked(restoreItem)).toHaveBeenCalledTimes(1));
    expect(vi.mocked(restoreItem)).toHaveBeenCalledWith(
      STORE,
      'dropped',
      DEFAULT_SETTINGS.retention,
      schedulers,
      NOW,
    );
    expect(await screen.findByText('Item moved back to the Inbox.')).toBeTruthy();
    change({ items: [{ ...dropped, status: 'inbox' }] });
    expect(await findShown('This item is in the Inbox.')).toBeTruthy();

    await userEvent.click(screen.getByRole('button', { name: 'Undo' }));
    await vi.waitFor(() =>
      expect(vi.mocked(discardItem)).toHaveBeenCalledWith(STORE, 'dropped', NOW),
    );
    expect(
      await screen.findByText('Could not undo. You can discard the item in the Inbox.'),
    ).toBeTruthy();
  });

  it('says when the item cannot be read, and Try again reads it again', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.mocked(itemStream).mockImplementationOnce(() => (_next, fail) => {
      queueMicrotask(() => fail(new Error('permission-denied')));
      return () => {};
    });
    setup({ path: '/library/regard', items: [regard()], cards: regardCards });

    expect(await screen.findByText('Could not load this item.')).toBeTruthy();
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByRole('heading', { name: 'regard' })).toBeTruthy();
  });
});

describe('Library item: Edit', () => {
  /** The content `approved('regard')` stores. */
  const STORED = { ...VOCAB, term: 'regard' };
  const regard = (change: Partial<Item> = {}) => approved('regard', 0, change);
  const EXAMPLE = 'She keeps meticulous notes of every experiment.';
  const EDITED = `${EXAMPLE} Always.`;
  const button = (name: string) => screen.getByRole('button', { name }) as HTMLButtonElement;
  /** The card's own term field: related words have a "Word or phrase" field too. */
  const termField = () =>
    screen.getAllByRole('textbox', { name: 'Word or phrase' })[0] as HTMLInputElement;
  const exampleField = () =>
    screen.getByRole('textbox', { name: 'Example 1' }) as HTMLTextAreaElement;
  const findExampleField = async () =>
    (await screen.findByRole('textbox', { name: 'Example 1' })) as HTMLTextAreaElement;
  const toast = (message: string) => screen.findByRole('status', { name: message });
  /** What a screen reader reads with a control, after its name. */
  const description = (element: Element) =>
    (element.getAttribute('aria-describedby') ?? '')
      .split(' ')
      .map((id) => document.getElementById(id)?.textContent ?? '')
      .join('');
  /** Edit card opens the fields in place of the card, and the learner starts in the first. */
  const openEdit = async (user: ReturnType<typeof userEvent.setup>) => {
    await user.click(await screen.findByRole('button', { name: 'Edit card' }));
    expect(document.activeElement).toBe(termField());
  };

  it('saves the card as tidied and shows it at once; Undo puts back the card it replaced', async () => {
    setup({ path: '/library/regard', items: [regard()] });
    const user = userEvent.setup();
    await openEdit(user);
    expect(screen.queryByRole('heading', { name: 'regard' })).toBeNull();

    await user.type(termField(), ' ');
    await user.type(exampleField(), ' Always.');
    // A second press before the screen shows the first one saves nothing again.
    button('Save').click();
    button('Save').click();

    // Tidied: the space typed after the term is not kept.
    const saved = { ...STORED, examples: [EDITED] };
    expect(vi.mocked(updateContent)).toHaveBeenCalledWith(
      STORE,
      'regard',
      { kind: 'vocab', content: saved },
      NOW,
    );
    // Shown at once, before the item's listener reports it; focus is back on Edit card.
    expect(await screen.findByText(EDITED)).toBeTruthy();
    expect(screen.queryByRole('textbox', { name: 'Example 1' })).toBeNull();
    expect(document.activeElement).toBe(button('Edit card'));
    expect(vi.mocked(updateContent)).toHaveBeenCalledTimes(1);

    // Later changes, from anywhere, show.
    change({ items: [regard({ content: saved })] });
    change({ items: [regard({ content: { ...STORED, examples: ['Changed elsewhere.'] } })] });
    expect(await screen.findByText('Changed elsewhere.')).toBeTruthy();

    // Undo puts back what the save replaced, as it was stored then.
    vi.mocked(updateContent).mockRejectedValueOnce(new Error('offline'));
    await user.click(within(await toast('Card saved.')).getByRole('button', { name: 'Undo' }));
    expect(vi.mocked(updateContent)).toHaveBeenLastCalledWith(
      STORE,
      'regard',
      { kind: 'vocab', content: STORED },
      NOW,
    );
    expect(
      await screen.findByText('Could not undo. You can edit the card in the Library.'),
    ).toBeTruthy();
  });

  it('never writes back a card another device changed unless the learner typed, and then says so', async () => {
    const elsewhere = { ...STORED, examples: ['Changed elsewhere.'] };
    setup({ path: '/library/regard', items: [regard()] });
    const user = userEvent.setup();

    // Nothing typed: Save closes the fields and writes nothing; the other device's card shows.
    await openEdit(user);
    change({ items: [regard({ content: elsewhere })] });
    await user.click(button('Save'));
    expect(await screen.findByText('Changed elsewhere.')).toBeTruthy();
    expect(vi.mocked(updateContent)).not.toHaveBeenCalled();

    // Nor does Cancel say that words were dropped.
    await openEdit(user);
    change({ items: [regard()] });
    await user.keyboard('{Escape}');
    expect(await findShown(EXAMPLE)).toBeTruthy();
    await new Promise((done) => setTimeout(done, 0));
    expect(screen.queryByRole('status', { name: 'Changes discarded.' })).toBeNull();

    // Typed: the save replaces the other device's change (last write wins), and says so;
    // Undo brings that change back.
    await openEdit(user);
    change({ items: [regard({ content: elsewhere })] });
    await user.type(exampleField(), ' Always.');
    await user.click(button('Save'));
    expect(vi.mocked(updateContent)).toHaveBeenCalledWith(
      STORE,
      'regard',
      { kind: 'vocab', content: { ...STORED, examples: [EDITED] } },
      NOW,
    );
    const said = await toast('Card saved. It replaced changes from another device.');
    await user.click(within(said).getByRole('button', { name: 'Undo' }));
    expect(vi.mocked(updateContent)).toHaveBeenLastCalledWith(
      STORE,
      'regard',
      { kind: 'vocab', content: elsewhere },
      NOW,
    );
  });

  it('keeps the fields waiting for a save that runs on after the learner left and came back', async () => {
    const saving = deferred();
    vi.mocked(updateContent).mockImplementationOnce(async () => {
      await saving.promise;
      return { kind: 'vocab', content: STORED };
    });
    setup({ path: '/library/regard', items: [regard()] });
    const user = userEvent.setup();
    await openEdit(user);
    await user.type(exampleField(), ' Always.');
    await user.click(button('Save'));

    await user.click(screen.getByRole('link', { name: 'Library' }));
    await user.click(await rowOf('regard'));
    expect((await findExampleField()).disabled).toBe(true);
    expect(button('Save').getAttribute('aria-busy')).toBe('true');
    expect(button('Cancel').disabled).toBe(true);
    // A second save, or a Cancel, waits for the first save to end.
    await user.click(button('Save'));
    pressKey('Enter', { ctrlKey: true }, button('Save'));
    pressKey('Escape', {}, button('Save'));
    flush();
    expect(exampleField().value).toBe(EDITED);
    expect(vi.mocked(updateContent)).toHaveBeenCalledTimes(1);

    saving.settle();
    await vi.waitFor(() => expect(screen.queryByRole('textbox', { name: 'Example 1' })).toBeNull());
    expect(await toast('Card saved.')).toBeTruthy();
    expect(vi.mocked(updateContent)).toHaveBeenCalledTimes(1);
  });

  it('keeps the fields and the words when saving fails, and focus goes back to them', async () => {
    blurWhenDisabled();
    const saving = deferred();
    vi.mocked(updateContent).mockImplementationOnce(async () => {
      await saving.promise;
      return null;
    });
    setup({ path: '/library/regard', items: [regard()] });
    const user = userEvent.setup();
    await openEdit(user);
    await user.type(exampleField(), ' Always.');

    pressKey('Enter', { ctrlKey: true }, exampleField());
    // The fields wait while the card is saved, which takes focus from the one in use.
    await vi.waitFor(() => expect(exampleField().disabled).toBe(true));
    expect(button('Save').getAttribute('aria-busy')).toBe('true');
    expect(button('Cancel').disabled).toBe(true);
    expect(document.activeElement).toBe(document.body);
    // Escape waits too: the edit is on its way.
    pressKey('Escape', {}, button('Save'));
    saving.fail(new Error('offline'));

    expect(await screen.findByText('Could not save. Try again.')).toBeTruthy();
    expect(exampleField().value).toBe(EDITED);
    expect(exampleField().disabled).toBe(false);
    expect(document.activeElement).toBe(exampleField());
    expect(screen.queryByText('Changes discarded.')).toBeNull();
  });

  it('goes to the field to fix, instead of saving, while the card needs a change', async () => {
    setup({ path: '/library/regard', items: [regard()] });
    const user = userEvent.setup();
    await openEdit(user);
    await user.clear(termField());
    await user.click(exampleField());

    expect(termField().getAttribute('aria-invalid')).toBe('true');
    // The same check and words as in the Inbox (screens.md §6).
    expect(description(button('Save'))).toBe('Fix the card first. Write the word or phrase.');
    await user.click(button('Save'));
    expect(document.activeElement).toBe(termField());
    pressKey('Enter', { metaKey: true }, termField());
    expect(vi.mocked(updateContent)).not.toHaveBeenCalled();

    await user.type(termField(), 'regarding');
    expect(button('Save').getAttribute('aria-describedby')).toBeNull();
    pressKey('Enter', { metaKey: true }, termField());
    await vi.waitFor(() =>
      expect(vi.mocked(updateContent)).toHaveBeenCalledWith(
        STORE,
        'regard',
        { kind: 'vocab', content: { ...STORED, term: 'regarding' } },
        NOW,
      ),
    );
  });

  it('leaves without saving on Cancel or Escape; Undo brings back the words it dropped', async () => {
    setup({ path: '/library/regard', items: [regard()] });
    const user = userEvent.setup();

    // Nothing typed: the fields close, and nothing is said.
    await openEdit(user);
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('textbox', { name: 'Example 1' })).toBeNull();
    expect(document.activeElement).toBe(button('Edit card'));
    await new Promise((done) => setTimeout(done, 0));
    expect(screen.queryByRole('status', { name: 'Changes discarded.' })).toBeNull();

    await openEdit(user);
    await user.type(exampleField(), ' Always.');
    await user.click(button('Cancel'));
    expect(screen.getByText(EXAMPLE)).toBeTruthy();
    expect(document.activeElement).toBe(button('Edit card'));
    await user.click(
      within(await toast('Changes discarded.')).getByRole('button', { name: 'Undo' }),
    );
    expect(exampleField().value).toBe(EDITED);
    expect(document.activeElement).toBe(termField());

    await user.keyboard('{Escape}');
    expect(screen.getByText(EXAMPLE)).toBeTruthy();
    expect(await toast('Changes discarded.')).toBeTruthy();
    expect(vi.mocked(updateContent)).not.toHaveBeenCalled();
  });

  it('closes without a write when Save would store the card as it is', async () => {
    setup({ path: '/library/regard', items: [regard({ status: 'archived' })] });
    const user = userEvent.setup();
    // An archived item's card can be edited too.
    await openEdit(user);
    await user.type(termField(), '  ');
    await user.click(button('Save'));

    expect(screen.queryByRole('textbox', { name: 'Example 1' })).toBeNull();
    expect(document.activeElement).toBe(button('Edit card'));
    expect(vi.mocked(updateContent)).not.toHaveBeenCalled();
    expect(screen.queryByText('Card saved.')).toBeNull();
  });

  it('keeps an open edit while the learner is on another screen', async () => {
    const { history } = setup({ path: '/library/regard', items: [regard()] });
    const user = userEvent.setup();
    await openEdit(user);
    await user.type(exampleField(), ' Always.');

    await user.click(screen.getByRole('link', { name: 'Library' }));
    await user.click(await rowOf('regard'));
    expect((await findExampleField()).value).toBe(EDITED);

    // Cancelled, then undone from another screen: the edit opens on its item again.
    await user.click(button('Cancel'));
    await user.click(screen.getByRole('link', { name: 'Library' }));
    await screen.findByRole('list', { name: 'Library items' });
    await user.click(
      within(await toast('Changes discarded.')).getByRole('button', { name: 'Undo' }),
    );
    expect(history.get()).toBe('/library/regard');
    expect((await findExampleField()).value).toBe(EDITED);
    // The item's screen loaded first; then focus went into the fields, not to the page.
    await vi.waitFor(() => expect(document.activeElement).toBe(termField()));
  });

  it('waits for a connection to edit or to save, and keeps what was typed', async () => {
    const { goOffline } = setup({ path: '/library/regard', items: [regard()] });
    const user = userEvent.setup();
    await openEdit(user);
    await user.type(exampleField(), ' Always.');
    goOffline();

    expect(button('Save').disabled).toBe(true);
    expect(description(button('Save'))).toBe('Saving needs a connection.');
    pressKey('Enter', { ctrlKey: true }, exampleField());
    expect(vi.mocked(updateContent)).not.toHaveBeenCalled();
    expect(exampleField().value).toBe(EDITED);

    await user.click(button('Cancel'));
    expect(button('Edit card').disabled).toBe(true);
    expect(description(button('Edit card'))).toBe('Changing this item needs a connection.');
  });

  it('has the microphone in every field but the two that hold IPA signs', async () => {
    const { voice } = createFakeVoice();
    setup({ path: '/library/regard', items: [regard()], voice });
    await openEdit(userEvent.setup());

    const fields = screen.getAllByRole('textbox');
    const silent = screen.getAllByRole('textbox', { name: /pronunciation$/ });
    expect(fields.length).toBeGreaterThan(10);
    expect(silent).toHaveLength(2);
    expect(screen.getAllByRole('button', { name: 'Speak instead of typing' })).toHaveLength(
      fields.length - silent.length,
    );
  });
});
