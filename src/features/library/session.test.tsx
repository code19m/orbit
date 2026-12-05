import { createEffect, createRoot, flush } from 'solid-js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { itemsCardsStream } from '~/data/cards';
import { type LibraryPage, libraryStream } from '~/data/items';
import type { Item } from '~/data/schemas';
import type { UserStore } from '~/data/store';
import { createLibrarySession, type LibrarySession, PAGE_SIZE } from './session';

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

const pageOf = (count: number, more: boolean): LibraryPage => ({
  items: Array.from({ length: count }, (_, n) => ({ id: `i${n}` }) as Item),
  more,
});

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

describe('Library session', () => {
  it('follows the cards of items in groups of 30, and each item once', () => {
    const ids = Array.from({ length: 35 }, (_, n) => `i${n}`);
    const read = session.cards(ids);
    touch(() => read('i0'));
    touch(() => read('i34'));
    touch(() => session.cards([...ids.slice(10), 'new'])('new'));

    expect(vi.mocked(itemsCardsStream).mock.calls.map(([, group]) => group)).toEqual([
      ids.slice(0, 30),
      ids.slice(30),
      ['new'],
    ]);
  });

  it('grows a page only from a full page of the length last asked for', async () => {
    vi.mocked(libraryStream).mockImplementation((_store, _status, count) => (next) => {
      queueMicrotask(() => next(pageOf(count, true)));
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

    session.grow('active', pageOf(PAGE_SIZE, true));
    await settle();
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
    // Each status has its own page.
    touch(() => session.page('archived'));
    expect(vi.mocked(libraryStream).mock.calls.at(-1)?.slice(1)).toEqual(['archived', PAGE_SIZE]);
  });
});
