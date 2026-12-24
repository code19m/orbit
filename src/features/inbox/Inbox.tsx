import {
  createEffect,
  createMemo,
  createSignal,
  createUniqueId,
  For,
  Loading,
  Match,
  Repeat,
  Show,
  Switch,
} from 'solid-js';
import { NotInInboxError, redraft } from '~/data/items';
import type { Item } from '~/data/schemas';
import { KIND_LABELS } from '~/features/card';
import { needsConnection, SAVE_FAILED } from '~/features/common';
import { useApp } from '~/features/context';
import { Button, EmptyState, Icon, ShimmerText, Skeleton, Surface, showToast } from '~/ui';
import { type DraftView, draftView, knownKind } from './draft-view';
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
  return (
    <div class={styles.page}>
      <Loading fallback={<ListSkeleton />}>
        <WritingStatus />
        <Show
          when={app.inbox().length > 0}
          fallback={
            <Show when={app.synced()}>
              <EmptyState title="Your Inbox is empty.">
                Capture a word or a question, and its card appears here.
              </EmptyState>
            </Show>
          }
        >
          <Surface padding="none">
            <ul class={styles.list} aria-label="Inbox items">
              {/* Keyed by id: a new snapshot updates rows in place, so focus stays put. */}
              <For each={app.inbox()} keyed={(item) => item.id}>
                {(item) => <Row item={item()} />}
              </For>
            </ul>
          </Surface>
        </Show>
      </Loading>
    </div>
  );
}

/**
 * The list's one status for screen readers (screens.md §6): a live region in each row would
 * talk over the others. It says the number once it stops changing for a moment.
 */
function WritingStatus() {
  const app = useApp();
  const writing = createMemo(
    () => app.inbox().filter((item) => draftView(item, app.clock()).state === 'writing').length,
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

function Row(props: { item: Item }) {
  const app = useApp();
  const textId = createUniqueId();
  const view = createMemo(() => draftView(props.item, app.clock()));
  const kind = createMemo(() => knownKind(props.item));
  const failed = () => {
    const current = view();
    return current.state === 'failed' ? current : undefined;
  };
  return (
    <li class={styles.row}>
      <a class={styles.link} href={`/inbox/${encodeURIComponent(props.item.id)}`}>
        <span class={styles.body}>
          <span id={textId} class={styles.text}>
            {props.item.text}
          </span>
          <span class={styles.meta}>
            <Show when={kind()}>
              {(known) => <span class={styles.kind}>{KIND_LABELS[known()]}</span>}
            </Show>
            <Status view={view()} />
          </span>
        </span>
        <Icon name="chevron-right" class={styles.chevron} />
      </a>
      <Show when={failed()}>
        {(current) => (
          <RetryDraft itemId={props.item.id} reason={current().reason} describedBy={textId} />
        )}
      </Show>
    </li>
  );
}

function Status(props: { view: DraftView }) {
  return (
    <Switch>
      <Match when={props.view.state === 'ready'}>
        <span class={styles.state}>
          <span class={styles.dot} aria-hidden="true" />
          Ready
        </span>
      </Match>
      <Match when={props.view.state === 'writing'}>
        {/* The list's status says it for screen readers. */}
        <ShimmerText live={false}>Writing the card</ShimmerText>
      </Match>
      {/* In the item screen's words. A failed row adds the reason and Try again below. */}
      <Match when={props.view.state === 'waiting' ? props.view : undefined}>
        {(view) => (
          <span class={styles.state}>
            <Icon name="clock" size="small" />
            {view().title}
          </span>
        )}
      </Match>
      <Match when={props.view.state === 'failed' ? props.view : undefined}>
        {(view) => <span class={styles.state}>{view().title}</span>}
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

/** Rows that are on their way, in the shape of the list. */
function ListSkeleton() {
  return (
    <div aria-busy="true">
      <span class="visually-hidden" role="status">
        Loading
      </span>
      <Surface padding="none">
        <ul class={styles.list}>
          <Repeat count={4}>
            {() => (
              <li class={[styles.row, styles.skeletonRow]}>
                <Skeleton width="65%" />
                <Skeleton width="35%" height="var(--text-meta)" />
              </li>
            )}
          </Repeat>
        </ul>
      </Surface>
    </div>
  );
}
