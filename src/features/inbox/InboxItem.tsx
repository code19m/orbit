import { useNavigate, useParams } from '@solidjs/router';
import {
  createEffect,
  createMemo,
  createSignal,
  createUniqueId,
  Loading,
  Match,
  resolve,
  Show,
  Switch,
} from 'solid-js';
import {
  type Approval,
  approveItem,
  DraftChangedError,
  discardItem,
  editCapture,
  NotInInboxError,
  redraft,
  restoreItem,
  setKind,
} from '~/data/items';
import type { Item, KindContent } from '~/data/schemas';
import type { Proposal } from '~/domain/content';
import { ITEM_KINDS, type ItemKind, type Level } from '~/domain/model';
import { CardView, KIND_LABELS } from '~/features/card';
import { needsConnection, SAVE_FAILED } from '~/features/common';
import { useApp } from '~/features/context';
import {
  Button,
  ButtonLink,
  EmptyState,
  Icon,
  type MenuItem,
  ShimmerText,
  Skeleton,
  Surface,
  showToast,
} from '~/ui';
import { type CaptureFields, CaptureSection, captureFields } from './Capture';
import { ActionBar, DecideChoices, type TopicChoice } from './Decide';
import { type DraftView, draftView, knownKind } from './draft-view';
import styles from './InboxItem.module.css';

/** Messages from screens.md §11. */
const HANDLED = 'This item was handled on another device.';
const CHANGED = 'This item changed on another device. Check the new draft.';
const MISSING = 'This item is no longer in the Inbox.';
const READY = 'The card is ready.';
const DISCARDED = 'Item discarded.';
/** Undo runs once the toast is gone: a discarded item can still be restored. */
const UNDO_FAILED = 'Could not undo. You can restore the item in the Library.';
const FINISH_EDIT = 'Save or cancel the edit first.';

type Action = 'approve' | 'discard' | 'edit' | 'restart';

/** Inbox item (screens.md §6): check the draft, then approve or change it. */
export function InboxItem() {
  const params = useParams<{ id: string }>();
  return (
    <Loading fallback={<ItemSkeleton />}>
      {/* Keyed: the next item gets a fresh screen, with its own choices and notices. */}
      <Show when={params.id} keyed>
        {(id: string) => <ItemScreen id={id} />}
      </Show>
    </Loading>
  );
}

/** The content to approve, with the kind it was drafted for. */
function contentOf(proposal: Proposal): KindContent {
  switch (proposal.kind) {
    case 'vocab':
      return { kind: 'vocab', content: proposal.content };
    case 'grammar':
      return { kind: 'grammar', content: proposal.content };
    case 'question':
      return { kind: 'question', content: proposal.content };
  }
}

/** A topic name with spaces tidied, as the topics repository stores it. */
const tidy = (name: string) => name.trim().replace(/\s+/g, ' ');
const keyOf = (name: string) => tidy(name).toLowerCase();

/**
 * Where to go after this item: the item below it in the list as it was when the learner
 * acted, else the newest one left, else the list.
 */
function nextPath(before: readonly Item[], after: readonly Item[], doneId: string): string {
  const open = new Set(after.map((item) => item.id));
  open.delete(doneId);
  const index = before.findIndex((item) => item.id === doneId);
  const next =
    before.slice(index + 1).find((item) => open.has(item.id)) ??
    after.find((item) => open.has(item.id));
  return next ? `/inbox/${encodeURIComponent(next.id)}` : '/inbox';
}

function ItemScreen(props: { id: string }) {
  const app = useApp();
  const navigate = useNavigate();

  // The item from the Inbox listener every screen shares: no second listener, and an item
  // that another device approved or discarded leaves this list, which is how that is noticed.
  const current = createMemo(() => app.inbox().find((item) => item.id === props.id));
  // The last version seen. It stays on screen while this device approves or discards it.
  const shown = createMemo<Item | undefined>((last) => current() ?? last);
  // This device approved or discarded the item and is moving on.
  const [leaving, setLeaving] = createSignal(false);
  // A write found the item already out of the Inbox, before the listener said so.
  const [gone, setGone] = createSignal(false);
  const presence = createMemo(() => {
    if (shown() === undefined) return 'missing';
    if (leaving()) return 'open';
    return gone() || current() === undefined ? 'handled' : 'open';
  });

  const view = createMemo((): DraftView => {
    const item = shown();
    return item ? draftView(item, app.clock()) : { state: 'writing' };
  });
  const proposal = () => {
    const draft = view();
    return draft.state === 'ready' ? draft.proposal : undefined;
  };

  // Choices. Until the learner picks, they follow the AI's suggestion for the current draft.
  const [levelChoice, setLevelChoice] = createSignal<Level | null>(null, { ownedWrite: true });
  const level = (): Level => levelChoice() ?? proposal()?.level ?? 'recognize';
  const [topicChoice, setTopicChoice] = createSignal<ReadonlySet<string> | null>(null, {
    ownedWrite: true,
  });
  // Names the learner typed. They stay pressed when a new draft arrives.
  const [newTopics, setNewTopics] = createSignal<readonly string[]>([]);

  // The draft was restarted while open. A restart from this device is expected; any other
  // came from another device, and the learner should know the draft is new.
  const [changedElsewhere, setChangedElsewhere] = createSignal(false, { ownedWrite: true });
  // A draft that finishes while the learner waits is announced.
  const [cardReady, setCardReady] = createSignal(false, { ownedWrite: true });
  const noteChangedElsewhere = () => {
    setChangedElsewhere(true);
    // The news is now the change, until the new draft is ready.
    setCardReady(false);
  };
  let ownRestart = false;
  createEffect(
    () => current()?.draft.revision,
    (revision, previous) => {
      if (revision === undefined || previous === undefined || revision === previous) return;
      // A new draft brings new suggestions: choices made for the old one no longer apply.
      setLevelChoice(null);
      setTopicChoice(null);
      if (ownRestart) ownRestart = false;
      else noteChangedElsewhere();
    },
  );
  createEffect(
    () => view().state,
    (state, previous) => {
      setCardReady(state === 'ready' && previous !== undefined && previous !== 'ready');
    },
  );
  const announcement = () => {
    if (presence() === 'handled') return HANDLED;
    if (presence() === 'missing') return MISSING;
    if (cardReady()) return READY;
    return changedElsewhere() ? CHANGED : '';
  };
  const topicChoices = createMemo((): TopicChoice[] => {
    const byKey = new Map<string, TopicChoice>();
    const add = (name: string) => {
      const key = keyOf(name);
      if (!byKey.has(key)) byKey.set(key, { key, name: tidy(name) });
    };
    // Suggested and new ones first: they start pressed. Then the learner's other topics.
    const theirs = new Map(app.topics().map((topic) => [keyOf(topic.name), topic.name]));
    for (const name of [...(proposal()?.topics ?? []), ...newTopics()]) {
      add(theirs.get(keyOf(name)) ?? name);
    }
    for (const topic of app.topics()) add(topic.name);
    return [...byKey.values()];
  });
  const selected = createMemo((): ReadonlySet<string> => {
    const names = new Map(app.topics().map((topic) => [topic.id, topic.name]));
    const kept = (shown()?.topicIds ?? []).flatMap((id) => names.get(id) ?? []);
    const chosen =
      topicChoice() ?? [...(proposal()?.topics ?? []), ...kept, ...newTopics()].map(keyOf);
    // Only topics on screen count: one deleted on another device is neither shown nor saved.
    const shownKeys = new Set(topicChoices().map((topic) => topic.key));
    return new Set([...chosen].filter((key) => shownKeys.has(key)));
  });
  const toggleTopic = (topic: TopicChoice) => {
    const next = new Set(selected());
    if (next.has(topic.key)) next.delete(topic.key);
    else next.add(topic.key);
    setTopicChoice(next);
  };
  const addTopic = (name: string) => {
    const key = keyOf(name);
    if (key === '') return;
    if (!topicChoices().some((topic) => topic.key === key)) {
      setNewTopics((names) => [...names, tidy(name)]);
    }
    setTopicChoice(new Set([...selected(), key]));
  };

  /**
   * The chosen topics: ids of the learner's own, and names of new ones. A new topic is created
   * with the approval, in its transaction, so a refused approval leaves no empty topic.
   */
  const chosenTopics = (): Pick<Approval, 'topicIds' | 'newTopics'> => {
    const known = app.topics();
    const ids = new Map(known.map((topic) => [keyOf(topic.name), topic.id]));
    const topicIds: string[] = [];
    const names: string[] = [];
    for (const topic of topicChoices()) {
      if (!selected().has(topic.key)) continue;
      const id = ids.get(topic.key);
      if (id === undefined) names.push(topic.name);
      else topicIds.push(id);
    }
    return { topicIds, newTopics: { names, known } };
  };

  // Writes. One at a time: a second press while one runs does nothing.
  const [editing, setEditing] = createSignal<CaptureFields | null>(null);
  const [working, setWorking] = createSignal<Action | null>(null);
  // Read by the handlers: the signal shows a new value only after the next flush.
  let inFlight = false;
  // Once the item is gone, the screen shows "handled" and no control can start a write: the
  // controls are removed and the shortcut goes with `approvable`.
  const idle = () => !inFlight && app.online();

  /** Runs a write and explains a failure. Resolves true when it succeeded. */
  const attempt = async (action: Action, write: () => Promise<unknown>): Promise<boolean> => {
    inFlight = true;
    setWorking(action);
    try {
      await write();
      return true;
    } catch (error) {
      if (error instanceof NotInInboxError) setGone(true);
      else if (error instanceof DraftChangedError) noteChangedElsewhere();
      else showToast({ message: SAVE_FAILED });
      return false;
    } finally {
      inFlight = false;
      setWorking(null);
    }
  };

  const approvable = () =>
    presence() === 'open' && proposal() !== undefined && app.online() && editing() === null;

  /** Moves on once this item left the Inbox. Back then skips the item, which is gone. */
  const leave = (before: readonly Item[], doneId: string) =>
    navigate(nextPath(before, app.inbox(), doneId), { replace: true });

  const approve = async () => {
    const item = current();
    const ready = proposal();
    if (!idle() || !approvable() || item === undefined || ready === undefined) return;
    const before = app.inbox();
    const approval: Approval = {
      approved: contentOf(ready),
      level: level(),
      ...chosenTopics(),
      // The revision on screen: approval is refused if the stored draft has moved on since.
      revision: item.draft.revision,
    };
    setLeaving(true);
    const done = await attempt('approve', async () => {
      const schedulers = await resolve(() => app.practice.schedulers());
      await approveItem(
        app.store,
        item.id,
        approval,
        app.settings().retention,
        schedulers,
        app.now(),
      );
    });
    if (done) leave(before, item.id);
    else setLeaving(false);
  };

  const undoDiscard = (itemId: string) => {
    resolve(() => app.practice.schedulers())
      .then((schedulers) =>
        restoreItem(app.store, itemId, app.settings().retention, schedulers, app.now()),
      )
      .catch(() => showToast({ message: UNDO_FAILED }));
  };

  const discard = async () => {
    const item = current();
    if (!idle() || item === undefined) return;
    const before = app.inbox();
    setLeaving(true);
    const done = await attempt('discard', () => discardItem(app.store, item.id, app.now()));
    if (!done) {
      setLeaving(false);
      return;
    }
    showToast({
      message: DISCARDED,
      action: { label: 'Undo', onAction: () => undoDiscard(item.id) },
    });
    leave(before, item.id);
  };

  /** Edit, Change kind and Draft again restart the draft from this device. */
  const restartWith = async (
    action: 'edit' | 'restart',
    write: () => Promise<void>,
  ): Promise<boolean> => {
    if (!idle()) return false;
    ownRestart = true;
    const done = await attempt(action, write);
    // The learner acted on the new draft; after a failed restart the notice still holds.
    if (done) setChangedElsewhere(false);
    else ownRestart = false;
    return done;
  };
  const draftAgain = () => restartWith('restart', () => redraft(app.store, props.id, app.now()));
  const changeKind = (kind: ItemKind) =>
    restartWith('restart', () => setKind(app.store, props.id, kind, app.now()));

  const menu = (): MenuItem[] => {
    const item = shown();
    const disabled = !app.online() || working() !== null;
    const kind = item ? knownKind(item) : null;
    return [
      ...ITEM_KINDS.filter((other) => other !== kind).map(
        (other): MenuItem => ({
          label: `Change kind to ${KIND_LABELS[other]}`,
          icon: 'tag',
          disabled,
          onSelect: () => void changeKind(other),
        }),
      ),
      { label: 'Draft again', icon: 'refresh', disabled, onSelect: () => void draftAgain() },
      { label: 'Discard', icon: 'trash', danger: true, disabled, onSelect: () => void discard() },
    ];
  };

  // ⌘/Ctrl+Enter approves, even from a text field: the one shortcut that works while typing
  // (screens.md §1, §10). Not from a sheet or a menu, which sit above the screen.
  const onKey = (event: KeyboardEvent) => {
    if (event.key !== 'Enter' || !(event.metaKey || event.ctrlKey)) return;
    if (event.defaultPrevented || event.repeat || event.isComposing) return;
    const target = event.target as HTMLElement | null;
    if (target?.closest('[role="dialog"], [role="alertdialog"], [role="menu"]')) return;
    event.preventDefault();
    void approve();
  };
  createEffect(approvable, (ready) => {
    if (!ready) return;
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  });

  const hint = () => {
    if (!app.online()) return needsConnection('Approving');
    return editing() === null ? undefined : FINISH_EDIT;
  };

  return (
    <div class={styles.page}>
      <p class="visually-hidden" role="status">
        {announcement()}
      </p>
      <Switch>
        <Match when={presence() === 'missing'}>
          <Gone title={MISSING} />
        </Match>
        <Match when={presence() === 'handled'}>
          <Gone title={HANDLED} />
        </Match>
        <Match when={shown()}>
          {(item) => (
            <>
              <CaptureSection
                item={item()}
                editing={editing()}
                onEdit={() => setEditing(captureFields(item()))}
                onCancel={() => setEditing(null)}
                onSave={async (capture) => {
                  const saved = await restartWith('edit', () =>
                    editCapture(app.store, props.id, capture, app.now()),
                  );
                  if (saved) setEditing(null);
                  return saved;
                }}
                saving={working() === 'edit'}
                online={app.online()}
              />
              <DraftSection
                view={view()}
                changedElsewhere={changedElsewhere()}
                retrying={working() === 'restart'}
                online={app.online()}
                onRetry={() => void draftAgain()}
              />
              <Show when={proposal()}>
                {(ready) => (
                  <DecideChoices
                    kind={ready().kind}
                    level={level()}
                    onLevel={setLevelChoice}
                    topics={topicChoices()}
                    selected={selected()}
                    onToggleTopic={toggleTopic}
                    onNewTopic={addTopic}
                  />
                )}
              </Show>
              <ActionBar
                menu={menu()}
                approving={working() === 'approve'}
                canApprove={approvable() && working() === null}
                hint={hint()}
                onApprove={() => void approve()}
              />
            </>
          )}
        </Match>
      </Switch>
    </div>
  );
}

/** The item is not here to process: say why, and lead back to the list. */
function Gone(props: { title: string }) {
  return (
    <EmptyState
      title={props.title}
      action={
        <ButtonLink
          href="/inbox"
          variant="secondary"
          icon="arrow-left"
          ref={(link: HTMLAnchorElement) => {
            // The control that had focus left with the item; start from the way back.
            queueMicrotask(() => {
              if (document.activeElement === document.body) link.focus();
            });
          }}
        >
          Back to Inbox
        </ButtonLink>
      }
    />
  );
}

function DraftSection(props: {
  view: DraftView;
  changedElsewhere: boolean;
  retrying: boolean;
  online: boolean;
  onRetry: () => void;
}) {
  const headingId = createUniqueId();
  const ready = () => (props.view.state === 'ready' ? props.view.proposal : undefined);
  const failed = () =>
    props.view.state === 'failed' || props.view.state === 'waiting' ? props.view : undefined;
  return (
    <section class={styles.draft} aria-labelledby={headingId}>
      <h2 id={headingId} class={styles.label}>
        Draft
      </h2>
      <Show when={props.changedElsewhere}>
        <p class={styles.notice}>
          <Icon name="refresh" size="small" />
          {CHANGED}
        </p>
      </Show>
      <Switch>
        <Match when={ready()}>
          {(proposal) => (
            <Surface class={styles.card}>
              <CardView {...contentOf(proposal())} headingLevel={3} />
            </Surface>
          )}
        </Match>
        <Match when={failed()}>
          {(failure) => (
            <Surface class={styles.failed}>
              <p class={styles.failedTitle}>
                {failure().state === 'waiting' ? 'Waiting to retry' : 'Could not write the card'}
              </p>
              <p class={styles.reason}>{failure().reason}</p>
              <div class={styles.retry}>
                <Button
                  size="small"
                  variant="secondary"
                  icon="refresh"
                  busy={props.retrying}
                  disabled={!props.online}
                  onClick={() => props.onRetry()}
                >
                  Try again
                </Button>
                <Show when={!props.online}>
                  <span class={styles.hint}>{needsConnection('Drafting')}</span>
                </Show>
              </div>
            </Surface>
          )}
        </Match>
        <Match when={props.view.state === 'writing'}>
          <Surface class={styles.card}>
            <div class={styles.writing} aria-busy="true">
              <ShimmerText>Writing the card</ShimmerText>
              <CardSkeleton />
            </div>
          </Surface>
        </Match>
      </Switch>
    </section>
  );
}

/** Bars in the shape of a card: title, pronunciation, meaning, examples. */
function CardSkeleton() {
  return (
    <div class={styles.skeleton}>
      <Skeleton width="55%" height="var(--text-headline)" />
      <Skeleton width="40%" />
      <Skeleton width="90%" class={styles.gapAbove} />
      <Skeleton width="75%" />
      <Skeleton width="60%" />
    </div>
  );
}

/** The screen while the Inbox loads. */
function ItemSkeleton() {
  return (
    <div class={styles.page} aria-busy="true">
      <span class="visually-hidden" role="status">
        Loading
      </span>
      <div class={styles.skeleton}>
        <Skeleton width="25%" height="var(--text-small)" />
        <Skeleton width="70%" height="var(--text-lead)" />
      </div>
      <Surface class={styles.card}>
        <CardSkeleton />
      </Surface>
    </div>
  );
}
