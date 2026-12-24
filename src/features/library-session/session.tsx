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
import { type Copies, valuesOf } from '~/data/copies';
import {
  itemStream,
  type LibraryPage,
  type LibraryStatus,
  libraryStream,
  parseLibraryPage,
} from '~/data/items';
import { live, type Source, startingWith } from '~/data/live';
import type { Card, Item } from '~/data/schemas';
import type { UserStore } from '~/data/store';
import type { CardContent } from '~/domain/edit';
import { useApp } from '~/features/context';
import { filtersKey, readFilters } from './filters';

/** How many rows the Library shows at first, and how many more Show more adds. */
export const PAGE_SIZE = 30;

/**
 * How long every item of a status stays followed after no search or filter needs them, and no
 * Library screen is open: clearing a search and typing another, or picking one filter after
 * another, then reads them only once.
 */
export const LET_GO_AFTER_MS = 30_000;

/**
 * How many groups of card listeners stay open when no screen shows their items, the most
 * recently shown first: going back to a list of up to 120 rows (these 4 groups of 30), or
 * clearing a search, then reads nothing again. The list lets go of its groups before the item
 * screen takes its own, so from a longer list the oldest close.
 */
export const IDLE_CARD_GROUPS = 4;

/** How many rows the list shows for one set of filters. */
interface Rows {
  /** The filters, as {@link filtersKey} writes them. */
  key: string;
  count: number;
}

/**
 * What the Library keeps for the signed-in session, so that coming back to the list, from an
 * item or another screen, reads nothing again and shows the same rows (architecture.md §3,
 * reads). A new listener reads its whole result once, so the page listeners stay open; one for
 * every item of a status, which can be many, stays only while a search needs it.
 */
export interface LibrarySession {
  /**
   * The newest items of a status, followed live: a page, or every item while a search needs
   * them ({@link holdAll}). The listener opens on first use; reading it suspends until its first
   * page arrives. The first page of active items starts as this device last saw it.
   */
  page(status: LibraryStatus): LibraryPage;
  /**
   * One item, followed live; null when it is gone. It starts as the list has it, so an item
   * opened from the list shows at once.
   */
  item(itemId: string): Source<Item | null>;
  /**
   * Follows twice as many items of a status, because `seen`, the page the list read, was not
   * enough. Only a full page of the length last asked for grows it: a shorter page, still on
   * screen while the longer one loads, asks for nothing more, so the length never doubles twice
   * for one page. A page that left out a damaged document is still full.
   */
  grow(status: LibraryStatus, seen: LibraryPage): void;
  /**
   * Follows every item of a status, for a search or filter that looks through all of them,
   * until the returned function lets go. Once nothing holds them and nothing stays
   * ({@link stay}), the status goes back to a page after {@link LET_GO_AFTER_MS}: one long
   * enough for the rows its list without filters shows.
   */
  holdAll(status: LibraryStatus): () => void;
  /** True while every item of a status is followed, held or not let go yet. */
  followsAll(status: LibraryStatus): boolean;
  /**
   * Keeps every status followed as it is until the returned function lets go: an item screen,
   * so that Back to the search it came from reads nothing again.
   */
  stay(): () => void;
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
  /**
   * The open edit of an item's card; undefined when its card is not being edited (screens.md
   * §8, Edit). An edit stays open while the learner is on other screens, until it is saved or
   * cancelled, and ends with the session at sign-out.
   */
  edit(itemId: string): OpenEdit | undefined;
  /** Opens or changes the edit of an item's card; null closes it. */
  setEdit(itemId: string, edit: OpenEdit | null): void;
  /**
   * Asks the item's screen to move focus into the edit's fields when it shows them next, such
   * as after Undo of Cancel from another screen. {@link takeEditFocus} answers once.
   */
  focusEdit(itemId: string): void;
  takeEditFocus(itemId: string): boolean;
  /**
   * The toast of an item's last Archive or Restore, which the next one takes away, also after
   * the learner left the item's screen and came back (screens.md §8).
   */
  archiveToast(itemId: string): number | undefined;
  setArchiveToast(itemId: string, toastId: number | undefined): void;
}

/** An edit of an item's card in the Library. */
export interface OpenEdit {
  /** The fields, as the learner has typed them so far. */
  card: CardContent;
  /**
   * The card as stored when the fields opened. Save and Cancel compare the fields to it, not
   * to the card stored now, which another device may have changed meanwhile.
   */
  from: CardContent;
  /** True while a save of it runs, also when the learner left the screen that started it. */
  saving: boolean;
}

/** One listener for the cards of up to {@link ITEMS_PER_CARD_QUERY} items. */
interface CardGroup {
  itemIds: readonly string[];
  cards: Accessor<Card[]>;
  /** How many computations show some of its items now. */
  users: number;
  close: () => void;
}

/** The items of one status that the Library follows. */
interface Listing {
  page: Accessor<LibraryPage>;
  /** The item as the last page had it. */
  known: (itemId: string) => Item | undefined;
  grow: (seen: LibraryPage) => void;
  holdAll: () => () => void;
  followsAll: Accessor<boolean>;
  /** Lets go of every item once nothing needs them any more. */
  review: () => void;
}

export function createLibrarySession(store: UserStore, copies: Copies): LibrarySession {
  // The listeners belong to the signed-in app, not to a screen: they end at sign-out.
  const owner = getOwner();
  const pages = new Map<LibraryStatus, Listing>();
  const [rows, setRows] = createSignal<Rows>({ key: '', count: PAGE_SIZE });
  const [edits, setEdits] = createSignal<ReadonlyMap<string, OpenEdit>>(new Map());
  // Plain: read once, when the item's screen shows the edit.
  const focusing = new Set<string>();
  // Plain: only the next Archive or Restore reads it.
  const archiveToasts = new Map<string, number>();
  // How many screens keep every status followed as it is.
  let staying = 0;

  const listing = (status: LibraryStatus) => {
    let found = pages.get(status);
    if (!found) {
      found = runWithOwner(owner, (): Listing => {
        const [length, setLength] = createSignal<number | 'all'>(PAGE_SIZE, { ownedWrite: true });
        // Plain variables, read by grow and review: a signal shows a new value only after the
        // flush. `asked` is the page length, kept while every item is followed.
        let asked = PAGE_SIZE;
        let all = false;
        let holds = 0;
        let timer: ReturnType<typeof setTimeout> | undefined;
        onCleanup(() => clearTimeout(timer));

        // Plain: read when an item opens.
        let last: LibraryPage | undefined;
        const pageStream = (count: number | 'all'): Source<LibraryPage> => {
          const server = libraryStream(store, status, count);
          // Only the page the list opens with has a copy. Another length keeps the page before
          // it on screen, which is newer than any copy.
          const source =
            status === 'active' && last === undefined
              ? valuesOf(copies.follow('library', parseLibraryPage, server))
              : server;
          return (next, error) =>
            source((page) => {
              last = page;
              next(page);
            }, error);
        };

        // A search typed in the moment between letting go and the page landing is not held: the
        // list still shows every item, so it finds its matches there, then the page lands short
        // and the search reads every item again, with a skeleton meanwhile. Holding it then would
        // open a new listener for every item, which reads them all again too. It needs a search
        // within that moment, 30 seconds after the last one, so it is left as is.
        const letGo = () => {
          timer = undefined;
          all = false;
          // Show more on the list without filters may have shown more rows than the page had,
          // from every item: the page keeps them on screen.
          const shown = rows();
          if (shown.key === filtersKey(readFilters({ state: status }))) {
            asked = Math.max(asked, shown.count);
          }
          setLength(asked);
        };
        const review = () => {
          clearTimeout(timer);
          const unneeded = all && holds === 0 && staying === 0;
          timer = unneeded ? setTimeout(letGo, LET_GO_AFTER_MS) : undefined;
        };
        return {
          // Deferred: another length holds nothing back. Until its page lands, the list keeps
          // the page it has, and a search typed meanwhile shows its matches there at once.
          page: createDeferred(() => from(pageStream(length()))),
          known: (itemId) => last?.items.find((item) => item.id === itemId),
          grow: (seen) => {
            if (all || !seen.more || seen.read < asked) return;
            asked *= 2;
            setLength(asked);
          },
          holdAll: () => {
            holds += 1;
            all = true;
            setLength('all');
            review();
            let held = true;
            return () => {
              if (!held) return;
              held = false;
              holds -= 1;
              review();
            };
          },
          followsAll: () => length() === 'all',
          review,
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
    item(itemId) {
      const source = itemStream(store, itemId);
      for (const each of pages.values()) {
        const known = each.known(itemId);
        if (known) return startingWith(known, source);
      }
      return source;
    },
    grow: (status, seen) => listing(status).grow(seen),
    holdAll: (status) => listing(status).holdAll(),
    followsAll: (status) => listing(status).followsAll(),
    stay() {
      staying += 1;
      for (const each of pages.values()) each.review();
      let stayed = true;
      return () => {
        if (!stayed) return;
        stayed = false;
        staying -= 1;
        for (const each of pages.values()) each.review();
      };
    },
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
    edit: (itemId) => edits().get(itemId),
    setEdit(itemId, edit) {
      setEdits((open) => {
        const next = new Map(open);
        if (edit === null) next.delete(itemId);
        else next.set(itemId, edit);
        return next;
      });
    },
    focusEdit: (itemId) => void focusing.add(itemId),
    takeEditFocus: (itemId) => focusing.delete(itemId),
    archiveToast: (itemId) => archiveToasts.get(itemId),
    setArchiveToast(itemId, toastId) {
      if (toastId === undefined) archiveToasts.delete(itemId);
      else archiveToasts.set(itemId, toastId);
    },
  };
}

const LibraryContext = createContext<LibrarySession>();

/** Keeps the Library's lists for the signed-in session; the app puts it around the screens. */
export function LibraryProvider(props: { children: JSX.Element }) {
  const app = useApp();
  const session = createLibrarySession(app.store, app.copies);
  return <LibraryContext value={session}>{props.children}</LibraryContext>;
}

export function useLibrary(): LibrarySession {
  return useContext(LibraryContext);
}
