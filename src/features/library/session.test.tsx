import { createEffect, createMemo, createRoot, createSignal, flush } from 'solid-js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { itemsCardsStream } from '~/data/cards';
import { type LibraryPage, libraryStream } from '~/data/items';
import type { Item } from '~/data/schemas';
import type { UserStore } from '~/data/store';
import { createLibrarySession, IDLE_CARD_GROUPS, type LibrarySession, PAGE_SIZE } from './session';

vi.mock('~/data/items', async (original) => ({
  ...(await original<typeof import('~/data/items')>()),
  libraryStream: vi.fn(),
}));
vi.mock('~/data/cards', async (original) => ({
  ...(await original<typeof import('~/data/cards')>()),
  itemsCardsStream: vi.fn(),
}));

const STORE = {} as UserStore;
const silent = () => () => {};

/** Reads a value that may not have arrived yet, which suspends; only the listener counts. */
function touch(read: () => unknown) {
  try {
    read();
  } catch {
    // Not ready: the listener is open and waits for its first snapshot.
  }
}

/** A page of `count` items that read `read` documents; fewer when some were damaged. */
const pageOf = (count: number, more: boolean, read = count): LibraryPage => ({
  items: Array.from({ length: count }, (_, n) => ({ id: `i${n}` }) as Item),
  read,
  more,
});

/** Item ids `g<n>-0`… for a group of card listeners of its own. */
const groupIds = (n: number, count = 30) => Array.from({ length: count }, (_, i) => `g${n}-${i}`);

let session: LibrarySession;
let dispose = () => {};

beforeEach(() => {
  vi.mocked(libraryStream).mockImplementation(() => silent);
  vi.mocked(itemsCardsStream).mockImplementation(() => silent);
  createRoot((done) => {
    dispose = done;
    session = createLibrarySession(STORE);
  });
});

afterEach(() => {
  dispose();
  vi.resetAllMocks();
});

/** A screen that shows these items' cards until it is hidden. */
function show(itemIds: string[]): () => void {
  return createRoot((hide) => {
    const read = session.cards(itemIds);
    for (const id of itemIds) touch(() => read(id));
    return hide;
  });
}

/** The item ids of each card listener opened, in order. */
const opened = () => vi.mocked(itemsCardsStream).mock.calls.map(([, ids]) => ids);

describe('Library session', () => {
  it('follows the cards of items in groups of 30, and each item once', () => {
    const ids = Array.from({ length: 35 }, (_, n) => `i${n}`);
    show(ids);
    show([...ids.slice(10), 'new']);

    expect(opened()).toEqual([ids.slice(0, 30), ids.slice(30), ['new']]);
  });

  it('closes card listeners no screen shows, past the most recently shown few', () => {
    const closed: string[][] = [];
    vi.mocked(itemsCardsStream).mockImplementation((_store, ids) => () => () => {
      closed.push([...ids]);
    });
    const kept = show(['shown']);
    for (let n = 1; n <= IDLE_CARD_GROUPS + 1; n++) show(groupIds(n))();
    // The least recently shown closes; one on screen never does.
    expect(closed).toEqual([groupIds(1)]);

    // An open group serves again without a new read; a closed one is read again.
    show(groupIds(2));
    show(groupIds(1));
    expect(opened().slice(-2)).toEqual([groupIds(IDLE_CARD_GROUPS + 1), groupIds(1)]);
    kept();
  });

  it('keeps the groups a screen still shows when its rows change', () => {
    const closed: string[][] = [];
    vi.mocked(itemsCardsStream).mockImplementation((_store, ids) => () => () => {
      closed.push([...ids]);
    });
    const many = Array.from({ length: IDLE_CARD_GROUPS + 2 }, (_, n) => groupIds(n)).flat();
    const [rows, setRows] = createSignal(many);
    createRoot(() =>
      createEffect(
        createMemo(() => session.cards(rows())),
        () => {},
      ),
    );
    flush();
    // A search shows one more item: more groups than stay open idle, all still shown.
    setRows([...many, 'new']);
    flush();

    expect(closed).toEqual([]);
    expect(opened()).toHaveLength(IDLE_CARD_GROUPS + 3);
  });

  it('grows a page only from a full page of the length last asked for', async () => {
    vi.mocked(libraryStream).mockImplementation((_store, _status, count) => (next) => {
      queueMicrotask(() => next(count === 'all' ? pageOf(100, false) : pageOf(count, true)));
      return () => {};
    });
    const limits = () => vi.mocked(libraryStream).mock.calls.map(([, , count]) => count);
    const settle = async () => {
      await Promise.resolve();
      flush();
    };
    // The list reads the page, which follows each new length.
    createRoot(() =>
      createEffect(
        () => session.page('active'),
        () => {},
      ),
    );
    await settle();
    expect(limits()).toEqual([PAGE_SIZE]);

    // A full page that left out a damaged document grows.
    session.grow('active', pageOf(PAGE_SIZE - 1, true, PAGE_SIZE));
    await settle();
    expect(limits()).toEqual([PAGE_SIZE, PAGE_SIZE * 2]);
    // The same page again, or a shorter one still on screen, asks for nothing more.
    session.grow('active', pageOf(PAGE_SIZE, true));
    session.grow('active', pageOf(PAGE_SIZE - 1, true));
    // The last page has nothing older.
    session.grow('active', pageOf(PAGE_SIZE * 2, false));
    await settle();
    expect(limits()).toEqual([PAGE_SIZE, PAGE_SIZE * 2]);

    session.grow('active', pageOf(PAGE_SIZE * 2, true));
    await settle();
    expect(limits()).toEqual([PAGE_SIZE, PAGE_SIZE * 2, PAGE_SIZE * 4]);

    // A search reads the whole status once; nothing grows after that.
    session.growAll('active');
    await settle();
    session.grow('active', pageOf(PAGE_SIZE * 4, true));
    await settle();
    session.growAll('active');
    await settle();
    expect(limits()).toEqual([PAGE_SIZE, PAGE_SIZE * 2, PAGE_SIZE * 4, 'all']);

    // Each status has its own page.
    touch(() => session.page('archived'));
    expect(vi.mocked(libraryStream).mock.calls.at(-1)?.slice(1)).toEqual(['archived', PAGE_SIZE]);
  });
});
