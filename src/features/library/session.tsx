import type { JSX } from '@solidjs/web';
import {
  type Accessor,
  createContext,
  createDeferred,
  createRoot,
  createSignal,
  from,
  getOwner,
  onCleanup,
  runWithOwner,
  useContext,
} from 'solid-js';
import { ITEMS_PER_CARD_QUERY, itemsCardsStream } from '~/data/cards';
import { type LibraryPage, type LibraryStatus, libraryStream } from '~/data/items';
import { live } from '~/data/live';
import type { Card } from '~/data/schemas';
import type { UserStore } from '~/data/store';
import { useApp } from '~/features/context';

/** How many rows the Library shows at first, and how many more Show more adds. */
export const PAGE_SIZE = 30;

/**
 * How many groups of card listeners stay open when no screen shows their items, the most
 * recently shown first: going back to the list, or clearing a search, then reads nothing again.
 */
export const IDLE_CARD_GROUPS = 4;

/** How many rows the list shows for one set of filters. */
interface Rows {
  /** The filters, as the list's address writes them. */
  key: string;
  count: number;
}

/**
 * What the Library keeps for the signed-in session, so that coming back to the list, from an
 * item or another screen, reads nothing again and shows the same rows (architecture.md §3,
 * reads). A new listener reads its whole result once, so the listeners stay open.
 */
export interface LibrarySession {
  /**
   * The newest items of a status, followed live. The listener opens on first use; reading it
   * suspends until its first page arrives.
   */
  page(status: LibraryStatus): LibraryPage;
  /**
   * Follows twice as many items of a status, because `seen`, the page the list read, was not
   * enough. Only a full page of the length last asked for grows it: a shorter page, still on
   * screen while the longer one loads, asks for nothing more, so the length never doubles twice
   * for one page. A page that left out a damaged document is still full.
   */
  grow(status: LibraryStatus, seen: LibraryPage): void;
  /** Follows every item of a status from now on, for a search that looks through all of them. */
  growAll(status: LibraryStatus): void;
  /**
   * Follows the cards of these items, in groups of {@link ITEMS_PER_CARD_QUERY}. Returns each
   * item's cards; reading them suspends until its group arrives. Call it in a computation, such
   * as a memo: the groups stay open while it shows the items, and a while after
   * ({@link IDLE_CARD_GROUPS}). An item's group serves every screen that shows it.
   */
  cards(itemIds: readonly string[]): (itemId: string) => Card[];
  /** How many rows the list showed, for the filters it showed them for. */
  rows: Accessor<Rows>;
  setRows(rows: Rows): void;
}

/** One listener for the cards of up to {@link ITEMS_PER_CARD_QUERY} items. */
interface CardGroup {
  itemIds: readonly string[];
  cards: Accessor<Card[]>;
  /** How many computations show some of its items now. */
  users: number;
  close: () => void;
}

export function createLibrarySession(store: UserStore): LibrarySession {
  // The listeners belong to the signed-in app, not to a screen: they end at sign-out.
  const owner = getOwner();
  const pages = new Map<
    LibraryStatus,
    {
      page: Accessor<LibraryPage>;
      grow: (seen: LibraryPage) => void;
      growAll: () => void;
    }
  >();
  const [rows, setRows] = createSignal<Rows>({ key: '', count: PAGE_SIZE });

  const listing = (status: LibraryStatus) => {
    let found = pages.get(status);
    if (!found) {
      found = runWithOwner(owner, () => {
        const [length, setLength] = createSignal<number | 'all'>(PAGE_SIZE, { ownedWrite: true });
        // The length asked for, read by grow: a signal shows a new value only after the flush.
        let asked: number | 'all' = PAGE_SIZE;
        return {
          // Deferred: a longer page holds nothing back. Until it lands, the list keeps the page
          // it has, and a search typed meanwhile shows its matches there at once.
          page: createDeferred(() => from(libraryStream(store, status, length()))),
          grow: (seen: LibraryPage) => {
            if (asked === 'all' || !seen.more || seen.read < asked) return;
            asked *= 2;
            setLength(asked);
          },
          growAll: () => {
            asked = 'all';
            setLength(asked);
          },
        };
      });
      pages.set(status, found);
    }
    return found;
  };

  const groupOf = new Map<string, CardGroup>();
  // Groups no computation shows, the least recently shown first.
  const idle = new Set<CardGroup>();
  const openGroup = (itemIds: readonly string[]): CardGroup =>
    runWithOwner(owner, () =>
      createRoot((close) => ({
        itemIds,
        cards: live(() => itemsCardsStream(store, itemIds)),
        users: 0,
        close,
      })),
    );
  const closeIdle = () => {
    for (const group of idle) {
      if (idle.size <= IDLE_CARD_GROUPS) return;
      idle.delete(group);
      group.close();
      for (const id of group.itemIds) {
        if (groupOf.get(id) === group) groupOf.delete(id);
      }
    }
  };

  return {
    page: (status) => listing(status).page(),
    grow: (status, seen) => listing(status).grow(seen),
    growAll: (status) => listing(status).growAll(),
    cards(itemIds) {
      const missing = itemIds.filter((id) => !groupOf.has(id));
      for (let start = 0; start < missing.length; start += ITEMS_PER_CARD_QUERY) {
        const group = openGroup(missing.slice(start, start + ITEMS_PER_CARD_QUERY));
        for (const id of group.itemIds) groupOf.set(id, group);
      }
      const shown = new Map<string, CardGroup>();
      for (const id of itemIds) {
        const group = groupOf.get(id);
        if (group) shown.set(id, group);
      }
      const held = new Set(shown.values());
      for (const group of held) {
        group.users += 1;
        idle.delete(group);
      }
      // A computation that runs again cleans up after its new run, which has taken back the
      // groups it still shows.
      onCleanup(() => {
        for (const group of held) {
          group.users -= 1;
          if (group.users === 0) idle.add(group);
        }
        closeIdle();
      });
      return (itemId) =>
        (shown.get(itemId)?.cards() ?? []).filter((card) => card.itemId === itemId);
    },
    rows,
    setRows,
  };
}

const LibraryContext = createContext<LibrarySession>();

/** Keeps the Library's lists for the signed-in session; the app puts it around the screens. */
export function LibraryProvider(props: { children: JSX.Element }) {
  const session = createLibrarySession(useApp().store);
  return <LibraryContext value={session}>{props.children}</LibraryContext>;
}

export function useLibrary(): LibrarySession {
  return useContext(LibraryContext);
}
