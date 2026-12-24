import {
  createEffect,
  createMemo,
  createSignal,
  createUniqueId,
  For,
  Loading,
  Match,
  Show,
  Switch,
} from 'solid-js';
import { NotInInboxError, redraft } from '~/data/items';
import type { Item } from '~/data/schemas';
import { Gloss, KindTile } from '~/features/card';
import { needsConnection, SAVE_FAILED, Waiting } from '~/features/common';
import { useApp } from '~/features/context';
import {
  Button,
  EmptyState,
  Row as ListRow,
  Rows,
  RowsSkeleton,
  RowValue,
  ShimmerText,
  Skeleton,
  Surface,
  showToast,
  Tag,
  Tile,
} from '~/ui';
import { contentOf, type DraftView, draftView, knownKind } from './draft-view';
import styles from './Inbox.module.css';

/** What the list's status says. Empty when no card is being written. */
const beingWritten = (count: number) =>
  count === 0 ? '' : `${count} ${count === 1 ? 'card' : 'cards'} being written`;

/**
 * How long the number of cards being written stays the same before the status says it. Paste
 * many starts many drafts, and they finish one after another: each change would be read out.
 */
export const STATUS_PAUSE_MS = 2000;

/** Inbox (screens.md §6, list): what was captured, oldest first, with each draft's state. */
export function Inbox() {
  const app = useApp();
  // An empty copy may be old, but without a connection it is all there is to go by.
  const known = () => !app.online() || app.synced();
  return (
    <Loading
      fallback={
        <Waiting>
          <ListSkeleton />
        </Waiting>
      }
    >
      <WritingStatus />
      <Show
        when={app.inbox().length > 0}
        fallback={
          <Show when={known()} fallback={<ListSkeleton />}>
            <EmptyState icon="inbox" title="Your Inbox is empty.">
              Capture a word or a question, and its card appears here.
            </EmptyState>
          </Show>
        }
      >
        <Surface padding="none">
          <Rows label="Inbox items">
            {/* Keyed by id: a new snapshot updates rows in place, so focus stays put. */}
            <For each={app.inbox()} keyed={(item) => item.id}>
              {(item) => <InboxRow item={item()} />}
            </For>
          </Rows>
        </Surface>
      </Show>
    </Loading>
  );
}

/**
 * The list's one status for screen readers (screens.md §6): a live region in each row would
 * talk over the others. It says the number once it stops changing for a moment.
 */
function WritingStatus() {
  const app = useApp();
  const writing = createMemo(
    () =>
      app.inbox().filter((item) => draftView(item, app.clock(), app.online()).state === 'writing')
        .length,
  );
  const [said, setSaid] = createSignal(0);
  createEffect(writing, (count) => {
    const timer = setTimeout(() => setSaid(count), STATUS_PAUSE_MS);
    return () => clearTimeout(timer);
  });
  return (
    <p class="visually-hidden" role="status">
      {beingWritten(said())}
    </p>
  );
}

export interface InboxRowProps {
  item: Item;
  /** Leave out the Ready tag, where a count beside the list says how many are ready. */
  untagged?: boolean | undefined;
}

/**
 * One captured item: what it is, its text, and what its draft says or how it goes. Used by the
 * list, and by Today for the first few items.
 */
export function InboxRow(props: InboxRowProps) {
  const app = useApp();
  const textId = createUniqueId();
  const view = createMemo(() => draftView(props.item, app.clock(), app.online()));
  const failed = () => {
    const current = view();
    return current.state === 'failed' ? current : undefined;
  };
  return (
    <ListRow
      href={`/inbox/${encodeURIComponent(props.item.id)}`}
      leading={<StateTile item={props.item} view={view()} />}
      title={props.item.text}
      titleId={textId}
      description={<Status view={view()} />}
      values={
        <Show when={view().state === 'ready' && !props.untagged}>
          {/* In a narrow list, the tile's accent and the card's words under the title say it. */}
          <RowValue secondary>
            <Tag tone="accent">Ready</Tag>
          </RowValue>
        </Show>
      }
      footer={
        <Show when={failed()}>
          {(current) => (
            <RetryDraft itemId={props.item.id} reason={current().reason} describedBy={textId} />
          )}
        </Show>
      }
    />
  );
}

/** The kind once it is known, in the accent when the card is ready to check; else the state. */
function StateTile(props: { item: Item; view: DraftView }) {
  const kind = createMemo(() => knownKind(props.item));
  return (
    <Switch>
      <Match when={props.view.state === 'writing'}>
        <Tile icon="sparkle" busy />
      </Match>
      <Match when={props.view.state === 'waiting' || props.view.state === 'offline'}>
        <Tile icon="clock" />
      </Match>
      <Match when={props.view.state === 'failed'}>
        <Tile icon="alert" />
      </Match>
      <Match when={kind()}>{(known) => <KindTile kind={known()} tone="accent" />}</Match>
    </Switch>
  );
}

function Status(props: { view: DraftView }) {
  return (
    <Switch>
      <Match when={props.view.state === 'ready' ? props.view : undefined}>
        {(view) => (
          <Loading fallback={<Skeleton width="var(--width-phrase)" />}>
            <Gloss card={contentOf(view().proposal)} />
          </Loading>
        )}
      </Match>
      <Match when={props.view.state === 'writing'}>
        {/* The list's status says it for screen readers. */}
        <ShimmerText live={false}>Writing the card</ShimmerText>
      </Match>
      {/* In the item screen's words. A failed row adds the reason and Try again below. */}
      <Match when={'title' in props.view ? props.view : undefined}>
        {(view) => <>{view().title}</>}
      </Match>
    </Switch>
  );
}

/** A failed draft's reason and Try again. Outside the row's link: a link holds no button. */
function RetryDraft(props: { itemId: string; reason: string; describedBy: string }) {
  const app = useApp();
  const [busy, setBusy] = createSignal(false);
  // Read by the handler: the signal shows a new value only after the next flush.
  let inFlight = false;

  const retry = async () => {
    if (inFlight || !app.online()) return;
    inFlight = true;
    setBusy(true);
    try {
      await redraft(app.store, props.itemId, app.now());
    } catch (error) {
      // Handled on another device: the row leaves the list by itself.
      if (!(error instanceof NotInInboxError)) showToast({ message: SAVE_FAILED });
    } finally {
      inFlight = false;
      setBusy(false);
    }
  };

  return (
    <div class={styles.failure}>
      <p class={styles.reason}>{props.reason}</p>
      <div class={styles.retry}>
        <Button
          size="small"
          variant="secondary"
          icon="refresh"
          busy={busy()}
          disabled={!app.online()}
          aria-describedby={props.describedBy}
          onClick={retry}
        >
          Try again
        </Button>
        <Show when={!app.online()}>
          <span class={styles.hint}>{needsConnection('Drafting')}</span>
        </Show>
      </div>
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
        <RowsSkeleton count={4} />
      </Surface>
    </div>
  );
}
