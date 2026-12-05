import { useSearchParams } from '@solidjs/router';
import {
  createEffect,
  createMemo,
  createSignal,
  Errored,
  For,
  Loading,
  Match,
  onSettled,
  Repeat,
  Show,
  Switch,
  untrack,
} from 'solid-js';
import type { Card, Item } from '~/data/schemas';
import { ITEM_KINDS, LEVELS } from '~/domain/model';
import { KIND_LABELS, LEVEL_LABELS } from '~/features/card';
import { ownsKeys } from '~/features/common';
import { useApp } from '~/features/context';
import { VoiceTextField } from '~/features/voice';
import { Button, ButtonLink, Chip, ChipRow, EmptyState, Icon, Skeleton, Surface } from '~/ui';
import { type Filters, isFiltered, matcher, readFilters } from './filters';
import styles from './Library.module.css';
import { LoadFailed } from './LoadFailed';
import { PAGE_SIZE, useLibrary } from './session';
import { kindOf, nextDue, titleOf } from './words';

const NOTHING_MATCHES = 'Nothing matches.';
const EMPTY = 'Your Library is empty.';

type FilterName = 'kind' | 'level' | 'topic' | 'state';

/**
 * Library (screens.md §8, list): every approved item, newest first, with search and filters
 * that live in the address. One page at a time; Show more adds the next.
 */
export function Library() {
  const app = useApp();
  const [params, setParams] = useSearchParams();
  const address = createMemo(() => readFilters(params));
  // The field owns what is typed; the address follows it. Bound to the address instead, a
  // keystroke could be undone by an address change that lands later.
  const [query, setQuery] = createSignal(untrack(() => address().q));
  const filters = createMemo((): Filters => {
    const current = address();
    // A topic deleted meanwhile filters nothing out.
    const topic = app.topics().some((known) => known.id === current.topic)
      ? current.topic
      : undefined;
    return { ...current, topic, q: query() };
  });

  let field: HTMLInputElement | HTMLTextAreaElement | undefined;
  const search = (q: string) => {
    setQuery(q);
    setParams({ q }, { replace: true });
  };
  // Replaces the address entry: Back leaves the Library instead of stepping through filters.
  const choose = (name: FilterName, value: string | undefined) =>
    setParams({ [name]: value }, { replace: true });
  const clear = () => {
    setQuery('');
    setParams({ q: null, kind: null, level: null, topic: null, state: null }, { replace: true });
  };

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
            hideLabel
            placeholder="Search your cards"
            value={query()}
            onChange={search}
            ref={(node) => {
              field = node;
            }}
            enterKeyHint="search"
            onKeyDown={(event) => {
              if (event.key === 'Escape' && query() !== '') {
                event.preventDefault();
                search('');
              }
            }}
          />
        </form>
      </search>
      <FilterChips filters={filters()} onChoose={choose} />
      <Errored
        fallback={(error, reset) => (
          <LoadFailed title="Could not load the Library." error={error()} onRetry={reset} />
        )}
      >
        {/* A new state is another list: its skeleton shows, not the other state's rows. */}
        <Loading fallback={<ListSkeleton />} on={filters().state}>
          <Results filters={filters()} onClear={clear} />
        </Loading>
      </Errored>
    </div>
  );
}

function FilterChips(props: {
  filters: Filters;
  onChoose: (name: FilterName, value: string | undefined) => void;
}) {
  const app = useApp();
  return (
    <div class={styles.filters}>
      <ChipRow label="Kind" scroll>
        <Chip
          pressed={props.filters.kind === undefined}
          onClick={() => props.onChoose('kind', undefined)}
        >
          All kinds
        </Chip>
        <For each={ITEM_KINDS}>
          {(kind) => (
            <Chip
              pressed={props.filters.kind === kind}
              onClick={() => props.onChoose('kind', kind)}
            >
              {KIND_LABELS[kind]}
            </Chip>
          )}
        </For>
      </ChipRow>
      <ChipRow label="Level" scroll>
        <Chip
          pressed={props.filters.level === undefined}
          onClick={() => props.onChoose('level', undefined)}
        >
          All levels
        </Chip>
        <For each={LEVELS}>
          {(level) => (
            <Chip
              pressed={props.filters.level === level}
              onClick={() => props.onChoose('level', level)}
            >
              {LEVEL_LABELS[level]}
            </Chip>
          )}
        </For>
      </ChipRow>
      <Show when={app.topics().length > 0}>
        <ChipRow label="Topic" scroll>
          <Chip
            pressed={props.filters.topic === undefined}
            onClick={() => props.onChoose('topic', undefined)}
          >
            All topics
          </Chip>
          <For each={app.topics()} keyed={(topic) => topic.id}>
            {(topic) => (
              <Chip
                pressed={props.filters.topic === topic().id}
                onClick={() => props.onChoose('topic', topic().id)}
              >
                {topic().name}
              </Chip>
            )}
          </For>
        </ChipRow>
      </Show>
      <ChipRow label="State" scroll>
        <Chip
          pressed={props.filters.state === 'active'}
          onClick={() => props.onChoose('state', undefined)}
        >
          Active
        </Chip>
        <Chip
          pressed={props.filters.state === 'archived'}
          onClick={() => props.onChoose('state', 'archived')}
        >
          Archived
        </Chip>
      </ChipRow>
    </div>
  );
}

function Results(props: { filters: Filters; onClear: () => void }) {
  const app = useApp();
  const library = useLibrary();
  const page = () => library.page(props.filters.state);
  const matches = createMemo(() => page().items.filter(matcher(props.filters)));

  // The rows shown, kept for the session per set of filters, so Back shows the same rows.
  const key = createMemo(() => JSON.stringify(props.filters));
  const shown = () => {
    const rows = library.rows();
    return rows.key === key() ? rows.count : PAGE_SIZE;
  };
  const visible = createMemo(() => matches().slice(0, shown()));
  // Fewer matches than rows to show, and older items to look through: the page grows. A
  // search or a filter may look through several pages before it fills its rows.
  const short = createMemo(() => matches().length < shown() && page().more);
  createEffect(
    () => (short() ? { status: props.filters.state, seen: page() } : null),
    (wanted) => {
      if (wanted) library.grow(wanted.status, wanted.seen);
    },
  );
  const more = () => matches().length > shown() || page().more;

  // Each row says when its item is next due; archived items have nothing due.
  const cards = createMemo(() =>
    library.cards(visible().flatMap((item) => (item.status === 'active' ? [item.id] : []))),
  );

  let list: HTMLUListElement | undefined;
  // After Show more, focus moves to the first new row, where reading goes on.
  let focusRow: number | null = null;
  createEffect(
    () => visible().length,
    (count) => {
      if (focusRow === null || count <= focusRow) return;
      list?.querySelectorAll('a')[focusRow]?.focus();
      focusRow = null;
    },
  );
  const showMore = () => {
    focusRow = shown();
    library.setRows({ key: key(), count: shown() + PAGE_SIZE });
  };

  const filtered = () => isFiltered(props.filters) || props.filters.state === 'archived';

  return (
    <>
      <p class="visually-hidden" role="status">
        {visible().length === 0 && !short() && filtered() ? NOTHING_MATCHES : ''}
      </p>
      <Switch>
        <Match when={visible().length === 0 && !short()}>
          <Show when={filtered()} fallback={<EmptyLibrary />}>
            <EmptyState
              title={NOTHING_MATCHES}
              action={
                <Button variant="secondary" onClick={() => props.onClear()}>
                  Clear filters
                </Button>
              }
            />
          </Show>
        </Match>
        <Match when={true}>
          <div class={styles.results} aria-busy={short() ? 'true' : undefined}>
            <Surface padding="none">
              <Show when={visible().length > 0}>
                <ul ref={list} class={styles.list} aria-label="Library items">
                  {/* Keyed by id: a new snapshot updates rows in place, so focus stays put. */}
                  <For each={visible()} keyed={(item) => item.id}>
                    {(item) => <Row item={item()} cards={cards()} now={app.clock()} />}
                  </For>
                </ul>
              </Show>
              <Show when={short()}>
                <SkeletonRows count={3} />
              </Show>
            </Surface>
            <Show when={more() && visible().length > 0}>
              <Button variant="secondary" block busy={short()} onClick={showMore}>
                Show more
              </Button>
            </Show>
          </div>
        </Match>
      </Switch>
    </>
  );
}

function Row(props: { item: Item; cards: (itemId: string) => Card[]; now: Date }) {
  const kind = createMemo(() => kindOf(props.item));
  const unreadable = () => props.item.approvedAt !== null && props.item.content === null;
  return (
    <li class={styles.row}>
      <a class={styles.link} href={`/library/${encodeURIComponent(props.item.id)}`}>
        <span class={styles.body}>
          <span class={styles.title}>{titleOf(props.item)}</span>
          <span class={styles.meta}>
            <Show when={kind()}>{(known) => <span>{KIND_LABELS[known()]}</span>}</Show>
            <Show when={props.item.level}>{(level) => <span>{LEVEL_LABELS[level()]}</span>}</Show>
            <Switch>
              <Match when={props.item.approvedAt === null}>
                <span>Discarded from the Inbox</span>
              </Match>
              <Match when={unreadable()}>
                <span>Could not be read</span>
              </Match>
              <Match when={props.item.status === 'active'}>
                <Loading fallback={<Skeleton width="6em" />}>
                  <Due cards={props.cards(props.item.id)} now={props.now} />
                </Loading>
              </Match>
            </Switch>
          </span>
        </span>
        <Icon name="chevron-right" class={styles.chevron} />
      </a>
    </li>
  );
}

function Due(props: { cards: Card[]; now: Date }) {
  return (
    <Show when={nextDue(props.cards, props.now)}>
      {(words) => <span class={styles.due}>{words()}</span>}
    </Show>
  );
}

/** Nothing approved yet: say where cards come from, and lead to the Inbox when it has some. */
function EmptyLibrary() {
  const app = useApp();
  const text = 'Approved cards appear here.';
  return (
    <Show when={app.inbox().length > 0} fallback={<EmptyState title={EMPTY}>{text}</EmptyState>}>
      <EmptyState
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
  );
}

function SkeletonRows(props: { count: number }) {
  return (
    <div aria-hidden="true">
      <Repeat count={props.count}>
        {() => (
          <div class={[styles.row, styles.skeletonRow]}>
            <Skeleton width="55%" />
            <Skeleton width="35%" height="var(--text-meta)" />
          </div>
        )}
      </Repeat>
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
        <SkeletonRows count={5} />
      </Surface>
    </div>
  );
}
