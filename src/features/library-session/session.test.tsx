import { createEffect, createMemo, createRoot, createSignal, flush } from 'solid-js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { itemsCardsStream } from '~/data/cards';
import type { Copies } from '~/data/copies';
import { itemStream, type LibraryPage, libraryStream } from '~/data/items';
import type { Item } from '~/data/schemas';
import type { UserStore } from '~/data/store';
import { filtersKey, readFilters } from './filters';
import {
  createLibrarySession,
  IDLE_CARD_GROUPS,
  LET_GO_AFTER_MS,
  type LibrarySession,
  PAGE_SIZE,
} from './session';

vi.mock('~/data/items', async (original) => ({
  ...(await original<typeof import('~/data/items')>()),
  libraryStream: vi.fn(),
  itemStream: vi.fn(),
}));
vi.mock('~/data/cards', async (original) => ({
  ...(await original<typeof import('~/data/cards')>()),
  itemsCardsStream: vi.fn(),
}));

const STORE = {} as UserStore;
const silent = () => () => {};

/** The page this device saw last, if any; the server's follows it. */
let copy: LibraryPage | undefined;
const copies: Copies = {
  follow: (_name, _parse, source) => (next, error) => {
    if (copy !== undefined) next({ value: copy as never, live: false });
    return source((value) => next({ value, live: true }), error);
  },
};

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
  copy = undefined;
  vi.mocked(libraryStream).mockImplementation(() => silent);
  vi.mocked(itemsCardsStream).mockImplementation(() => silent);
  createRoot((done) => {
    dispose = done;
    session = createLibrarySession(STORE, copies);
  });
});

afterEach(() => {
  dispose();
  vi.resetAllMocks();
  vi.useRealTimers();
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

/** The lengths each page listener was opened with, in order. */
const limits = () => vi.mocked(libraryStream).mock.calls.map(([, , count]) => count);

/** Lets the listeners send their pages, and the list read them. */
async function settle() {
  await Promise.resolve();
  flush();
}

/** A list that reads the active page, which follows each new length. Returns what closed. */
function followPages(): (number | 'all')[] {
  const closed: (number | 'all')[] = [];
  vi.mocked(libraryStream).mockImplementation((_store, _status, count) => (next) => {
    queueMicrotask(() => next(count === 'all' ? pageOf(100, false) : pageOf(count, true)));
    return () => closed.push(count);
  });
  createRoot(() =>
    createEffect(
      () => session.page('active'),
      () => {},
    ),
  );
  return closed;
}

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

  it('never closes a group that a screen shows again after it was idle', () => {
    const closed: string[][] = [];
    vi.mocked(itemsCardsStream).mockImplementation((_store, ids) => () => () => {
      closed.push([...ids]);
    });
    show(groupIds(0))();
    const again = show(groupIds(0));
    for (let n = 1; n <= IDLE_CARD_GROUPS + 1; n++) show(groupIds(n))();

    expect(closed).toEqual([groupIds(1)]);
    again();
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
    followPages();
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

    // While every item is followed, nothing grows.
    session.holdAll('active');
    await settle();
    session.grow('active', pageOf(PAGE_SIZE * 4, true));
    await settle();
    expect(limits()).toEqual([PAGE_SIZE, PAGE_SIZE * 2, PAGE_SIZE * 4, 'all']);

    // Each status has its own page.
    touch(() => session.page('archived'));
    expect(vi.mocked(libraryStream).mock.calls.at(-1)?.slice(1)).toEqual(['archived', PAGE_SIZE]);
  });

  it('follows every item while a search holds them, and lets go a while after', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const closed = followPages();
    await settle();
    const wait = async (ms: number) => {
      vi.advanceTimersByTime(ms);
      await settle();
    };

    const first = session.holdAll('active');
    const second = session.holdAll('active');
    await settle();
    expect(limits()).toEqual([PAGE_SIZE, 'all']);
    expect(session.followsAll('active')).toBe(true);

    // One search still holds them; letting go twice counts once.
    first();
    first();
    await wait(LET_GO_AFTER_MS);
    // Held again soon after nothing held them, they are not read again.
    second();
    await wait(LET_GO_AFTER_MS - 1);
    const third = session.holdAll('active');
    await wait(LET_GO_AFTER_MS);
    expect(closed).toEqual([PAGE_SIZE]);

    // While an item screen is open, nothing is let go.
    const leave = session.stay();
    third();
    await wait(LET_GO_AFTER_MS);
    expect(closed).toEqual([PAGE_SIZE]);

    // Then a page again: the length asked before, or more for the rows the list without
    // filters shows. Rows of a search do not count.
    session.setRows({ key: filtersKey(readFilters({ q: 'w' })), count: PAGE_SIZE * 5 });
    flush();
    leave();
    leave();
    await wait(LET_GO_AFTER_MS);
    expect(session.followsAll('active')).toBe(false);
    expect(closed).toEqual([PAGE_SIZE, 'all']);

    const fourth = session.holdAll('active');
    await settle();
    session.setRows({ key: filtersKey(readFilters({})), count: PAGE_SIZE * 3 });
    flush();
    fourth();
    await wait(LET_GO_AFTER_MS);
    expect(limits()).toEqual([PAGE_SIZE, 'all', PAGE_SIZE, 'all', PAGE_SIZE * 3]);

    // Signing out leaves nothing waiting to run.
    session.holdAll('active')();
    expect(vi.getTimerCount()).toBe(1);
    dispose();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('opens with the page this device saw last, and only that page has a copy', () => {
    copy = pageOf(2, false);
    expect(session.page('active')).toEqual(copy);

    touch(() => session.page('archived'));
    expect(() => session.page('archived')).toThrow();
  });

  it('opens an item as the list shows it, then follows it', async () => {
    followPages();
    await settle();
    const seen: (Item | null)[] = [];
    let send: (item: Item | null) => void = () => {};
    vi.mocked(itemStream).mockImplementation(() => (next) => {
      send = next;
      return () => {};
    });

    session.item('i0')(
      (item) => seen.push(item),
      () => {},
    );
    expect(seen).toEqual([{ id: 'i0' }]);
    send(null);
    expect(seen).toEqual([{ id: 'i0' }, null]);
  });

  it('waits for an item that no list has', () => {
    vi.mocked(itemStream).mockImplementation(() => silent);
    const next = vi.fn();
    session.item('i0')(next, () => {});
    expect(next).not.toHaveBeenCalled();
  });
});
