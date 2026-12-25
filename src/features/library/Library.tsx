import { useLocation, useSearchParams } from '@solidjs/router';
import type { JSX } from '@solidjs/web';
import {
  createEffect,
  createMemo,
  createSignal,
  createUniqueId,
  Errored,
  For,
  Loading,
  Match,
  onCleanup,
  onSettled,
  Show,
  Switch,
  untrack,
} from 'solid-js';
import type { LibraryPage, LibraryStatus } from '~/data/items';
import { type Card, type Item, itemContent } from '~/data/schemas';
import { ITEM_KINDS, LEVELS } from '~/domain/model';
import { topicFilters } from '~/domain/topics';
import { LEVEL_LABELS } from '~/features/card';
import { Failed, ownsKeys, Waiting } from '~/features/common';
import { useApp } from '~/features/context';
import { Gloss, KIND_LABELS, KindTile } from '~/features/item-row';
import {
  chosenFilters,
  type Filters,
  filtersKey,
  isFiltered,
  kindOf,
  matcher,
  nextDue,
  PAGE_SIZE,
  readFilters,
  titleOf,
  useLibrary,
} from '~/features/library-session';
import { VoiceTextField } from '~/features/voice';
import {
  Badge,
  Button,
  ButtonLink,
  Chip,
  ChipRow,
  EmptyState,
  Row as ListRow,
  Rows,
  RowsSkeleton,
  RowValue,
  SegmentedControl,
  type SegmentOption,
  Skeleton,
  Surface,
} from '~/ui';
import styles from './Library.module.css';

const NOTHING_MATCHES = 'Nothing matches.';
const NOTHING_HERE = 'Nothing matches on this device.';
const EMPTY = 'Your Library is empty.';
const NO_ACTIVE = 'No active items.';
const REST = 'The rest of the Library needs a connection.';
const DISCARDED = 'Discarded from the Inbox';
const UNREADABLE = 'Could not be read';

/**
 * How long typing pauses before the address follows the search field. Safari allows 100
 * history changes (pushState and replaceState together) per 10 seconds, then throws a
 * SecurityError (WebKit, Source/WebCore/page/History.cpp, updateAndCheckStateObjectQuota), so
 * the address must not change on every keystroke.
 */
const ADDRESS_PAUSE_MS = 300;

type FilterName = 'kind' | 'level' | 'topic' | 'state';

/** Names what the button of an empty result clears. */
function clearLabel(filters: Filters): string {
  if (filters.q.trim() === '') return 'Clear filters';
  return chosenFilters(filters) > 0 ? 'Clear search and filters' : 'Clear search';
}

const STATES: readonly SegmentOption<LibraryStatus>[] = [
  { value: 'active', label: 'Active' },
  { value: 'archived', label: 'Archived' },
];

/**
 * Library (screens.md §8, list): every approved item, newest first, with search and filters
 * that live in the address. One page at a time; Show more adds the next.
 */
export function Library() {
  const app = useApp();
  const [params, setParams] = useSearchParams();
  const location = useLocation();
  const address = createMemo(() => readFilters(params));
  /** This screen's path; once the address has another, the learner has left. */
  const path = untrack(() => location.pathname);

  /** A search this screen wrote to the address: a new object for each write. */
  const [wrote, setWrote] = createSignal({ q: untrack(() => address().q) }, { ownedWrite: true });
  const addressSearch = createMemo(() => address().q);
  // The field owns what is typed, and the address follows it after a pause in typing. Bound to
  // the address instead, a keystroke could be undone by an address change that lands later. A
  // writable memo: typing writes it, and a new search in the address derives it again, in the
  // same update as that address. The search this screen wrote, landing, keeps what was typed
  // since; any other search (a link to the Library, Back) takes the field's place. `landed` is
  // the last write that landed or gave way to another search.
  const [fieldSearch, setFieldSearch] = createSignal<{ q: string; landed: { q: string } }>(
    (shown) => {
      const q = addressSearch();
      const own = untrack(wrote);
      const landing = shown !== undefined && shown.landed !== own && q === own.q;
      return { q: landing ? shown.q : q, landed: own };
    },
    { ownedWrite: true },
  );
  const query = () => fieldSearch().q;
  /** The search in the address, as this screen last wrote or read it. */
  const written = () =>
    untrack(() => (fieldSearch().landed === wrote() ? addressSearch() : wrote().q));
  let timer: ReturnType<typeof setTimeout> | undefined;
  const filters = createMemo((): Filters => {
    const current = address();
    // A topic that is not offered, such as one deleted meanwhile, filters nothing out.
    const topic = topicFilters(app.topics()).find(({ id }) => id === current.topic)?.id;
    return { ...current, topic, q: query() };
  });
  // Only another state is another list. A memo: each search is a new `filters` object.
  const state = createMemo(() => filters().state);

  // Every change replaces the address entry, so Back leaves the Library instead of stepping
  // through filters. A search on its way goes with any change. A handler reads the search as it
  // was before its own change, so one that changes it passes the new search on.
  const write = (
    q: string,
    change: Partial<Record<FilterName, string | null | undefined>> = {},
  ) => {
    clearTimeout(timer);
    timer = undefined;
    setWrote({ q });
    setParams({ q, ...change }, { replace: true });
  };
  const writeSearch = (q = untrack(query)) => {
    // Chrome moves focus out of the field when the next screen takes its place, after the
    // address changed: written then, the search would land in that screen's address.
    if (q === written() || untrack(() => location.pathname) !== path) return;
    write(q);
  };
  const search = (q: string, now = false) => {
    setFieldSearch((shown) => ({ ...shown, q }));
    clearTimeout(timer);
    if (now) writeSearch(q);
    else timer = setTimeout(() => writeSearch(), ADDRESS_PAUSE_MS);
  };
  const choose = (name: FilterName, value: string | undefined) =>
    write(untrack(query), { [name]: value });

  let field: HTMLInputElement | HTMLTextAreaElement | undefined;
  let toggle: HTMLButtonElement | undefined;
  const toggleShown = () => toggle !== undefined && toggle.getClientRects().length > 0;
  /**
   * For a button that leaves with the list it belongs to: the search field, or Filters where it
   * shows (phones and tablets), since focusing the field there would open the keyboard over the
   * list. An empty Library hides Filters once the new list settles: focus then goes to the field.
   */
  const focusTop = () => {
    (toggleShown() ? toggle : field)?.focus();
    onSettled(() => {
      if (document.activeElement === toggle && !toggleShown()) field?.focus();
    });
  };
  const clear = () => {
    setFieldSearch((shown) => ({ ...shown, q: '' }));
    write('', { kind: null, level: null, topic: null, state: null });
    focusTop();
  };
  const clearChips = () => {
    write(untrack(query), { kind: null, level: null, topic: null, state: null });
    focusTop();
  };
  const showArchived = () => {
    write(untrack(query), { state: 'archived' });
    focusTop();
  };

  const chosen = createMemo(() => chosenFilters(filters()));
  // Narrow windows show the filters behind Filters (screens.md §8). They open by themselves when a filter
  // becomes chosen without them, such as from the address or Show archived, in the same update as
  // that change. A writable memo: Filters writes it, and it derives again only when the first
  // filter is chosen or the last one cleared. It waits for the topics: a deleted topic in the
  // address chooses nothing.
  const anyChosen = createMemo(() => chosen() > 0);
  const [filtersOpen, setFiltersOpen] = createSignal<boolean>(
    (open) => anyChosen() || open === true,
  );
  const filtersId = createUniqueId();
  // A link or a key that leaves the screen may leave focus in the field, so the search on its
  // way is dropped with the screen.
  onCleanup(() => clearTimeout(timer));

  // "/" moves to the search field (screens.md §10), unless the learner is typing or in a sheet.
  onSettled(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== '/' || event.defaultPrevented || event.repeat) return;
      if (event.metaKey || event.ctrlKey || event.altKey || ownsKeys(event)) return;
      event.preventDefault();
      field?.focus();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  });

  return (
    <div class={styles.page}>
      <div class={styles.tools}>
        <search class={styles.search}>
          <form
            onSubmit={(event) => {
              event.preventDefault();
              // On a phone, the keyboard's Search key hides the keyboard to show the results.
              field?.blur();
            }}
          >
            <VoiceTextField
              label="Search the Library"
              writes="phrase"
              hideLabel
              placeholder="Search"
              value={query()}
              onChange={(q) => search(q)}
              ref={(node) => {
                field = node;
                node.addEventListener('blur', () => writeSearch());
              }}
              enterKeyHint="search"
              onKeyDown={(event) => {
                // In an empty field, Escape is left to what is around it.
                if (event.key === 'Escape' && query() !== '') {
                  event.preventDefault();
                  search('', true);
                }
              }}
            />
          </form>
        </search>
        <Button
          ref={(node: HTMLButtonElement) => {
            toggle = node;
          }}
          variant="secondary"
          icon="filter"
          class={styles.toggle}
          aria-expanded={filtersOpen() ? 'true' : 'false'}
          aria-controls={filtersId}
          // "Filters, 2 chosen": browsers put a space before a badge's own spoken label.
          aria-label={chosen() > 0 ? `Filters, ${chosen()} chosen` : undefined}
          onClick={() => setFiltersOpen((open) => !open)}
        >
          Filters <Badge count={chosen()} label={`${chosen()} chosen`} />
        </Button>
      </div>
      <FilterPanel
        id={filtersId}
        open={filtersOpen()}
        filters={filters()}
        chosen={chosen()}
        onChoose={choose}
        onClear={clearChips}
      />
      <div class={styles.list}>
        <Errored
          fallback={(error, reset) => (
            <Failed
              title="Could not load the Library."
              error={error()}
              online={app.online()}
              onRetry={reset}
            />
          )}
        >
          {/* A new state is another list: its skeleton shows, not the other state's rows. */}
          <Loading
            fallback={
              <Waiting>
                <ListSkeleton />
              </Waiting>
            }
            on={state()}
          >
            <Results filters={filters()} onClear={clear} onShowArchived={showArchived} />
          </Loading>
        </Errored>
      </div>
    </div>
  );
}

/**
 * The filters, a group for each: beside the list where there is room, else behind Filters. A
 * chosen chip is let go by pressing it again, so no group needs a chip for "all".
 */
function FilterPanel(props: {
  id: string;
  /** Shown in narrow windows too; wide ones always show it. */
  open: boolean;
  filters: Filters;
  chosen: number;
  onChoose: (name: FilterName, value: string | undefined) => void;
  onClear: () => void;
}) {
  const app = useApp();
  const topics = () => topicFilters(app.topics());
  return (
    <section
      id={props.id}
      class={styles.filters}
      data-open={props.open ? '' : undefined}
      aria-label="Filters"
    >
      <FilterGroup title="Kind">
        <For each={ITEM_KINDS}>
          {(kind) => (
            <FilterChip name="kind" value={kind} filters={props.filters} onChoose={props.onChoose}>
              {KIND_LABELS[kind]}
            </FilterChip>
          )}
        </For>
      </FilterGroup>
      <FilterGroup title="Level">
        <For each={LEVELS}>
          {(level) => (
            <FilterChip
              name="level"
              value={level}
              filters={props.filters}
              onChoose={props.onChoose}
            >
              {LEVEL_LABELS[level]}
            </FilterChip>
          )}
        </For>
      </FilterGroup>
      <Show when={topics().length > 0}>
        <FilterGroup title="Topic">
          <For each={topics()} keyed={(topic) => topic.id}>
            {(topic) => (
              <FilterChip
                name="topic"
                value={topic().id}
                filters={props.filters}
                onChoose={props.onChoose}
              >
                {topic().name}
              </FilterChip>
            )}
          </For>
        </FilterGroup>
      </Show>
      <SegmentedControl
        label="State"
        options={STATES}
        value={props.filters.state}
        onChange={(state) => props.onChoose('state', state === 'archived' ? state : undefined)}
      />
      <Show when={props.chosen > 0}>
        <Button
          variant="secondary"
          size="medium"
          class={styles.clear}
          onClick={() => props.onClear()}
        >
          Clear filters
        </Button>
      </Show>
    </section>
  );
}

/** A chip that chooses one value of a filter, or lets it go when it is the chosen one. */
function FilterChip(props: {
  name: 'kind' | 'level' | 'topic';
  value: string;
  filters: Filters;
  onChoose: (name: FilterName, value: string | undefined) => void;
  children: JSX.Element;
}) {
  const pressed = () => props.filters[props.name] === props.value;
  return (
    <Chip
      pressed={pressed()}
      onClick={() => props.onChoose(props.name, pressed() ? undefined : props.value)}
    >
      {props.children}
    </Chip>
  );
}

function FilterGroup(props: { title: string; children: JSX.Element }) {
  return (
    <div class={styles.group}>
      {/* The chips' group carries the same name for screen readers. */}
      <span class={styles.groupTitle} aria-hidden="true">
        {props.title}
      </span>
      <ChipRow label={props.title}>{props.children}</ChipRow>
    </div>
  );
}

function Results(props: { filters: Filters; onClear: () => void; onShowArchived: () => void }) {
  const app = useApp();
  const library = useLibrary();
  const page = () => library.page(props.filters.state);
  const matches = createMemo(() => page().items.filter(matcher(props.filters)));

  // The rows shown, kept for the session per set of filters, so Back shows the same rows.
  const key = createMemo(() => filtersKey(props.filters));
  const shown = () => {
    const rows = library.rows();
    return rows.key === key() ? rows.count : PAGE_SIZE;
  };
  const visible = createMemo(() => matches().slice(0, shown()));
  // Fewer rows than to show, and older items to look through. Without a search or filter, the
  // page's documents count: one that could not be read is left out of the rows, but a page
  // grown for it would come up short again.
  const short = createMemo(
    () => (isFiltered(props.filters) ? matches().length : page().read) < shown() && page().more,
  );
  // Without a search or filter, the page grows (Show more).
  createEffect(
    () =>
      short() && !isFiltered(props.filters) ? { status: props.filters.state, seen: page() } : null,
    (wanted) => {
      if (wanted) library.grow(wanted.status, wanted.seen);
    },
  );
  // With one, every item of the state is followed instead, until the search and filters are
  // cleared or the learner leaves the Library: looking through ever longer pages would read the
  // newest items again each time. While they are followed, every search looks through them.
  const whole = createMemo(() =>
    isFiltered(props.filters) && (short() || library.followsAll(props.filters.state))
      ? props.filters.state
      : null,
  );
  createEffect(whole, (status) => (status ? library.holdAll(status) : undefined));
  /** Older items are on their way. Without a connection none come, and the list says so. */
  const loading = () => short() && app.online();
  /** More rows can show: some that this device has, or older items from the server. */
  const more = () => matches().length > shown() || (page().more && app.online());

  // Each row says when its item is next due; archived items have nothing due.
  const cards = createMemo(() =>
    library.cards(visible().flatMap((item) => (item.status === 'active' ? [item.id] : []))),
  );

  let list: HTMLUListElement | undefined;
  // After Show more, focus moves to the first new row, where reading goes on, or to the last
  // row when there was nothing more. Only while focus is still on the button, or was dropped
  // with it: the learner may have moved on meanwhile.
  let moving: { row: number; from: Element } | null = null;
  createEffect(
    () => ({ count: visible().length, waiting: loading() }),
    ({ count, waiting }) => {
      if (moving === null || (count <= moving.row && waiting)) return;
      const { row, from } = moving;
      moving = null;
      const focused = document.activeElement;
      if (focused !== from && focused !== document.body && focused !== null) return;
      list?.querySelectorAll('a')[Math.min(row, count - 1)]?.focus();
    },
  );
  const showMore = (from: Element) => {
    moving = { row: shown(), from };
    library.setRows({ key: key(), count: shown() + PAGE_SIZE });
  };

  const filtered = () => isFiltered(props.filters) || props.filters.state === 'archived';

  return (
    <>
      <p class="visually-hidden" role="status">
        <Show when={visible().length === 0 && !short()}>
          <Show
            when={filtered()}
            fallback={
              // As EmptyLibrary decides, quietly when the archived page cannot be read.
              <Errored fallback="">
                <Show when={hasArchivedCards(library.page('archived'))}>{NO_ACTIVE}</Show>
              </Errored>
            }
          >
            {NOTHING_MATCHES}
          </Show>
        </Show>
        <Show when={visible().length === 0 && short() && !loading()}>
          {NOTHING_HERE} {REST}
        </Show>
      </p>
      <Switch>
        <Match when={visible().length === 0 && !short()}>
          <Show
            when={filtered()}
            fallback={<EmptyLibrary onShowArchived={() => props.onShowArchived()} />}
          >
            {/* Without a search, the button does what Clear filters in the panel does: one is
                enough (Library.module.css). */}
            <div class={props.filters.q.trim() === '' ? styles.nothing : undefined}>
              <EmptyState
                icon="search"
                title={NOTHING_MATCHES}
                action={
                  <Button variant="secondary" onClick={() => props.onClear()}>
                    {clearLabel(props.filters)}
                  </Button>
                }
              />
            </div>
          </Show>
        </Match>
        <Match when={visible().length === 0 && !loading()}>
          <EmptyState icon="wifi-off" title={NOTHING_HERE}>
            {REST}
          </EmptyState>
        </Match>
        <Match when={true}>
          <div class={styles.results} aria-busy={loading() ? 'true' : undefined}>
            <Surface padding="none">
              <Show when={visible().length > 0}>
                <Rows
                  ref={(element) => {
                    list = element;
                  }}
                  label="Library items"
                >
                  {/* Keyed by id: a new snapshot updates rows in place, so focus stays put. */}
                  <For each={visible()} keyed={(item) => item.id}>
                    {(item) => <Row item={item()} cards={cards()} now={app.clock()} />}
                  </For>
                </Rows>
              </Show>
              <Show when={loading()}>
                <RowsSkeleton count={3} />
              </Show>
            </Surface>
            <Switch>
              <Match when={visible().length > 0 && more()}>
                <Button
                  variant="secondary"
                  block
                  busy={loading()}
                  onClick={(event) => showMore(event.currentTarget)}
                >
                  Show more
                </Button>
              </Match>
              <Match when={page().more && !app.online()}>
                <p class={styles.rest}>{REST}</p>
              </Match>
            </Switch>
          </div>
        </Match>
      </Switch>
    </>
  );
}

function Row(props: { item: Item; cards: (itemId: string) => Card[]; now: Date }) {
  const app = useApp();
  const kind = createMemo(() => kindOf(props.item));
  const content = createMemo(() => itemContent(props.item));
  return (
    <ListRow
      href={`/library/${encodeURIComponent(props.item.id)}`}
      leading={<Show when={kind()}>{(known) => <KindTile kind={known()} />}</Show>}
      title={titleOf(props.item)}
      description={
        <Show when={content()} fallback={props.item.approvedAt === null ? DISCARDED : UNREADABLE}>
          {(card) => (
            <Loading fallback={<Skeleton width="var(--width-phrase)" />}>
              <Gloss card={card()} />
            </Loading>
          )}
        </Show>
      }
      values={
        <Show when={content()}>
          <Show when={props.item.level}>
            {(level) => <RowValue secondary>{LEVEL_LABELS[level()]}</RowValue>}
          </Show>
          <Show when={props.item.status === 'active'}>
            <RowValue>
              {/* Without a connection the cards do not come: nothing in place of a guess. */}
              <Loading
                fallback={
                  <Show when={app.online()}>
                    <Skeleton width="var(--width-phrase)" />
                  </Show>
                }
              >
                <Due cards={props.cards(props.item.id)} now={props.now} />
              </Loading>
            </RowValue>
          </Show>
        </Show>
      }
    />
  );
}

function Due(props: { cards: Card[]; now: Date }) {
  return <Show when={nextDue(props.cards, props.now)}>{(words) => <>{words()}</>}</Show>;
}

/**
 * True when the archived page shows that the learner has archived cards: an approved item, a
 * document that could not be read, or more items than the page holds. Captures discarded from
 * the Inbox are archived too, but they are not cards.
 */
function hasArchivedCards(page: LibraryPage): boolean {
  const approved = page.items.some((item) => item.approvedAt !== null);
  return approved || page.read > page.items.length || page.more;
}

/**
 * No active item, and no search or filter. With archived cards, lead to them. Without, say
 * where cards come from and lead to the Inbox when it has some. The archived page is read only
 * here (and in the status line beside it). A Library with no item at all, not even a discarded
 * capture, hides the search's filters, which have nothing to choose from (Library.module.css).
 * When the archived page cannot be read, the active list still shows, and the filters stay:
 * Archived says what failed when the learner chooses it.
 */
function EmptyLibrary(props: { onShowArchived: () => void }) {
  const library = useLibrary();
  const archived = () => library.page('archived');
  return (
    <Errored fallback={() => <NoCards empty={false} />}>
      <Show
        when={hasArchivedCards(archived())}
        fallback={<NoCards empty={archived().read === 0} />}
      >
        <EmptyState
          icon="library"
          title={NO_ACTIVE}
          action={
            <Button variant="secondary" onClick={() => props.onShowArchived()}>
              Show archived
            </Button>
          }
        />
      </Show>
    </Errored>
  );
}

/** Say where cards come from, and lead to the Inbox when it has some. */
function NoCards(props: { empty: boolean }) {
  const app = useApp();
  const text = 'Approved cards appear here.';
  return (
    <div class={props.empty ? styles.empty : undefined}>
      <Show
        when={app.inbox().length > 0}
        fallback={
          <EmptyState icon="library" title={EMPTY}>
            {text}
          </EmptyState>
        }
      >
        <EmptyState
          icon="library"
          title={EMPTY}
          action={
            <ButtonLink href="/inbox" variant="secondary" icon="inbox">
              Open Inbox
            </ButtonLink>
          }
        >
          {text}
        </EmptyState>
      </Show>
    </div>
  );
}

/** The list on its way, in its shape. */
function ListSkeleton() {
  return (
    <div aria-busy="true">
      <span class="visually-hidden" role="status">
        Loading
      </span>
      <Surface padding="none">
        <RowsSkeleton count={6} />
      </Surface>
    </div>
  );
}
