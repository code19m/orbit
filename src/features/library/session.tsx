import type { JSX } from '@solidjs/web';
import {
  type Accessor,
  createContext,
  createSignal,
  getOwner,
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
   * for one page.
   */
  grow(status: LibraryStatus, seen: LibraryPage): void;
  /**
   * Follows the cards of these items too, in groups of {@link ITEMS_PER_CARD_QUERY}, each item
   * once per session. Returns each item's cards; reading them suspends until its group arrives.
   */
  cards(itemIds: readonly string[]): (itemId: string) => Card[];
  /** How many rows the list showed, for the filters it showed them for. */
  rows: Accessor<Rows>;
  setRows(rows: Rows): void;
}

export function createLibrarySession(store: UserStore): LibrarySession {
  // The listeners belong to the signed-in app, not to a screen: they end at sign-out.
  const owner = getOwner();
  const pages = new Map<
    LibraryStatus,
    { page: Accessor<LibraryPage>; grow: (seen: LibraryPage) => void }
  >();
  const cardsOf = new Map<string, Accessor<Card[]>>();
  const [rows, setRows] = createSignal<Rows>({ key: '', count: PAGE_SIZE });

  const listing = (status: LibraryStatus) => {
    let found = pages.get(status);
    if (!found) {
      found = runWithOwner(owner, () => {
        const [limit, setLimit] = createSignal(PAGE_SIZE, { ownedWrite: true });
        // The length asked for, read by grow: a signal shows a new value only after the flush.
        let asked = PAGE_SIZE;
        return {
          page: live(() => libraryStream(store, status, limit())),
          grow: (seen: LibraryPage) => {
            if (!seen.more || seen.items.length < asked) return;
            asked *= 2;
            setLimit(asked);
          },
        };
      });
      pages.set(status, found);
    }
    return found;
  };

  return {
    page: (status) => listing(status).page(),
    grow: (status, seen) => listing(status).grow(seen),
    cards(itemIds) {
      const missing = itemIds.filter((id) => !cardsOf.has(id));
      for (let start = 0; start < missing.length; start += ITEMS_PER_CARD_QUERY) {
        const group = missing.slice(start, start + ITEMS_PER_CARD_QUERY);
        const cards = runWithOwner(owner, () => live(() => itemsCardsStream(store, group)));
        for (const id of group) cardsOf.set(id, cards);
      }
      return (itemId) => (cardsOf.get(itemId)?.() ?? []).filter((card) => card.itemId === itemId);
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
