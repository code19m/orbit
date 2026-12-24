import { createMemo, createSignal, createUniqueId, Loading, Match, Show, Switch } from 'solid-js';
import { NotInInboxError, redraft } from '~/data/items';
import type { Item } from '~/data/schemas';
import { needsConnection, SAVE_FAILED } from '~/features/common';
import { useApp } from '~/features/context';
import {
  Button,
  Row as ListRow,
  RowValue,
  ShimmerText,
  Skeleton,
  showToast,
  Tag,
  Tile,
} from '~/ui';
import { contentOf, type DraftView, draftView, knownKind } from './draft-view';
import { Gloss } from './Gloss';
import styles from './InboxRow.module.css';
import { KindTile } from './KindTile';

export interface InboxRowProps {
  item: Item;
  /** Leave out the Ready tag, where a count beside the list says how many are ready. */
  untagged?: boolean | undefined;
}

/** One captured item: what it is, its text, and what its draft says or how it goes. */
export function InboxRow(props: InboxRowProps) {
  const app = useApp();
  const textId = createUniqueId();
  const view = createMemo(() => draftView(props.item, app.clock()));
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

/** The kind, in the accent once the card is ready to check. Before it is known, the state. */
function StateTile(props: { item: Item; view: DraftView }) {
  const kind = createMemo(() => knownKind(props.item));
  const writing = () => props.view.state === 'writing';
  return (
    <Switch>
      <Match when={kind()}>
        {(known) => (
          <KindTile
            kind={known()}
            tone={props.view.state === 'ready' ? 'accent' : 'quiet'}
            busy={writing()}
          />
        )}
      </Match>
      <Match when={writing()}>
        <Tile icon="sparkle" busy />
      </Match>
      <Match when={props.view.state === 'waiting'}>
        <Tile icon="clock" />
      </Match>
      <Match when={props.view.state === 'failed'}>
        <Tile icon="alert" />
      </Match>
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
      <Match when={props.view.state === 'waiting' ? props.view : undefined}>
        {(view) => <>{view().title}</>}
      </Match>
      <Match when={props.view.state === 'failed' ? props.view : undefined}>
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
