import { useParams } from '@solidjs/router';
import {
  createEffect,
  createMemo,
  createSignal,
  createUniqueId,
  Errored,
  For,
  Loading,
  Match,
  onSettled,
  Repeat,
  resolve,
  Show,
  Switch,
} from 'solid-js';
import {
  archiveItem,
  changeLevel,
  discardItem,
  itemStream,
  restoreItem,
  setTopics,
} from '~/data/items';
import { live } from '~/data/live';
import type { Item, KindContent } from '~/data/schemas';
import type { Proposal } from '~/domain/content';
import { type Level, TEMPLATES } from '~/domain/model';
import { topicKey } from '~/domain/topics';
import { CardView, KIND_LABELS, LEVEL_OPTIONS, levelNote } from '~/features/card';
import { needsConnection, SAVE_FAILED, UNDO_FAILED } from '~/features/common';
import { useApp } from '~/features/context';
import {
  Button,
  ButtonLink,
  EmptyState,
  Icon,
  type IconName,
  SegmentedControl,
  Skeleton,
  Surface,
  showToast,
} from '~/ui';
import { createChoice } from './choice';
import styles from './LibraryItem.module.css';
import { LoadFailed } from './LoadFailed';
import { useLibrary } from './session';
import { type TopicsChange, TopicsSheet } from './TopicsSheet';
import { cardState, kindOf, TEMPLATE_NAMES } from './words';

/** Messages from screens.md §11. */
const GONE = 'This item is not in the Library.';
const IN_INBOX = 'This item is in the Inbox.';
const UNREADABLE = 'This card could not be read.';
const ARCHIVED = 'Item archived.';
const RESTORED = 'Item restored.';
const MOVED_TO_INBOX = 'Item moved back to the Inbox.';
/** Undo runs once the toast is gone, maybe from another screen: say where to finish by hand. */
const UNDO_ARCHIVE_FAILED = 'Could not undo. You can restore the item in the Library.';
const UNDO_RESTORE_FAILED = 'Could not undo. You can archive the item in the Library.';
const OFFLINE = needsConnection('Changing this item');

/** Library item (screens.md §8): the card, its cards' states, and what can change. */
export function LibraryItem() {
  const params = useParams<{ id: string }>();
  const library = useLibrary();
  // Back to the search this item was opened from reads nothing again.
  onSettled(() => library.stay());
  return (
    <div class={styles.page}>
      {/* Keyed: another item gets a fresh screen, with its own listener and choices. */}
      <Show when={params.id} keyed>
        {(id: string) => (
          <Errored
            fallback={(error, reset) => (
              <LoadFailed title="Could not load this item." error={error()} onRetry={reset} />
            )}
          >
            <Loading fallback={<ItemSkeleton />}>
              <ItemScreen id={id} />
            </Loading>
          </Errored>
        )}
      </Show>
    </div>
  );
}

/** The content the card view shows; null when stored content cannot be read. */
function contentOf(item: Item): KindContent | null {
  switch (item.kind) {
    case 'vocab':
      return item.content ? { kind: 'vocab', content: item.content } : null;
    case 'grammar':
      return item.content ? { kind: 'grammar', content: item.content } : null;
    case 'question':
      return item.content ? { kind: 'question', content: item.content } : null;
    default:
      return null;
  }
}

/** A discarded item's last draft, as the Inbox showed it. */
function draftContent(proposal: Proposal): KindContent {
  switch (proposal.kind) {
    case 'vocab':
      return { kind: 'vocab', content: proposal.content };
    case 'grammar':
      return { kind: 'grammar', content: proposal.content };
    case 'question':
      return { kind: 'question', content: proposal.content };
  }
}

function ItemScreen(props: { id: string }) {
  const app = useApp();
  // Its own listener: one read when the screen opens, then changes from any device.
  const item = live(() => itemStream(app.store, props.id));
  const announcement = () => {
    const found = item();
    if (found === null) return GONE;
    return found.status === 'inbox' ? IN_INBOX : '';
  };
  return (
    <>
      <p class="visually-hidden" role="status">
        {announcement()}
      </p>
      <Switch>
        <Match when={item() === null}>
          <Elsewhere title={GONE} href="/library" icon="arrow-left">
            Back to Library
          </Elsewhere>
        </Match>
        <Match when={item()?.status === 'inbox'}>
          <Elsewhere title={IN_INBOX} href={`/inbox/${encodeURIComponent(props.id)}`} icon="inbox">
            Open in Inbox
          </Elsewhere>
        </Match>
        <Match when={item()?.approvedAt === null ? item() : undefined}>
          {(found) => <Discarded item={found()} />}
        </Match>
        <Match when={item()}>{(found) => <Approved item={found()} />}</Match>
      </Switch>
    </>
  );
}

/** The item is not here to show: say where it is, and lead there. */
function Elsewhere(props: { title: string; href: string; icon: IconName; children: string }) {
  return (
    <EmptyState
      title={props.title}
      action={
        <ButtonLink
          href={props.href}
          variant="secondary"
          icon={props.icon}
          ref={(link: HTMLAnchorElement) => {
            // The control that had focus left with the item; start from the way on.
            queueMicrotask(() => {
              if (document.activeElement === document.body) link.focus();
            });
          }}
        >
          {props.children}
        </ButtonLink>
      }
    />
  );
}

/** Schedulers for the writes that touch cards; they are ready long before a learner acts. */
function useWrites() {
  const app = useApp();
  return {
    schedulers: () => resolve(() => app.practice.schedulers()),
    failed: () => showToast({ message: SAVE_FAILED }),
  };
}

function Approved(props: { item: Item }) {
  const app = useApp();
  const writes = useWrites();
  const hintId = createUniqueId();

  // Each change shows at once and saves in the background (choice.ts).
  const level = createChoice<Level>({
    stored: () => props.item.level ?? 'recognize',
    snapshot: () => props.item,
    write: async (value) => {
      const schedulers = await writes.schedulers();
      const retention = app.settings().retention;
      await changeLevel(app.store, props.item.id, value, retention, schedulers, app.now());
    },
    onError: writes.failed,
  });
  const active = createChoice<boolean>({
    stored: () => props.item.status === 'active',
    snapshot: () => props.item,
    write: async (value) => {
      const schedulers = await writes.schedulers();
      const write = value ? restoreItem : archiveItem;
      await write(app.store, props.item.id, app.settings().retention, schedulers, app.now());
    },
    onError: writes.failed,
  });
  const topics = createChoice<TopicsChange>({
    stored: () => ({ topicIds: [...props.item.topicIds], names: [] }),
    snapshot: () => props.item,
    write: async (change) => {
      const schedulers = await writes.schedulers();
      const known = app.topics();
      await setTopics(
        app.store,
        props.item.id,
        change.topicIds,
        app.settings().retention,
        schedulers,
        app.now(),
        { names: change.names, known },
      );
    },
    onError: writes.failed,
  });

  // The sheet shows the topics the topics listener reported. Until it reports the ones the last
  // save created, a second save could create them again or leave them out, so Change topics
  // waits for them. Firestore may report the item before or after the save resolves, so this
  // waits on the topics, not on the item.
  const [created, setCreated] = createSignal<readonly string[]>([], { ownedWrite: true });
  const knownTopic = (name: string) =>
    app.topics().find((topic) => topicKey(topic.name) === topicKey(name));
  const creatingTopics = createMemo(() => created().some((name) => !knownTopic(name)));
  // Once they are reported, a later delete on another device does not make the button wait.
  createEffect(creatingTopics, (waiting) => {
    if (!waiting) setCreated([]);
  });
  const [editingTopics, setEditingTopics] = createSignal(false);
  const saveTopics = async (change: TopicsChange) => {
    if (!(await topics.choose(change))) return;
    setCreated(change.names);
    setEditingTopics(false);
  };
  /** The item's topics as the screen shows them, by id: new ones once they are reported. */
  const shownTopicIds = () => {
    const shown = topics.value();
    const fresh = shown.names.flatMap((name) => knownTopic(name)?.id ?? []);
    return [...new Set([...shown.topicIds, ...fresh])];
  };

  const undoArchive = (itemId: string, archived: boolean) => {
    writes
      .schedulers()
      .then((schedulers) => {
        const undo = archived ? restoreItem : archiveItem;
        return undo(app.store, itemId, app.settings().retention, schedulers, app.now());
      })
      .catch(() => showToast({ message: archived ? UNDO_ARCHIVE_FAILED : UNDO_RESTORE_FAILED }));
  };
  const toggleArchive = async () => {
    if (!app.online()) return;
    const archiving = active.value();
    const itemId = props.item.id;
    if (!(await active.choose(!archiving))) return;
    showToast({
      message: archiving ? ARCHIVED : RESTORED,
      action: { label: 'Undo', onAction: () => undoArchive(itemId, archiving) },
    });
  };

  const archiveButton = () => (
    <Button
      variant="secondary"
      icon={active.value() ? 'archive' : 'archive-arrow-up'}
      busy={active.saving()}
      disabled={!app.online() && !active.saving()}
      aria-describedby={app.online() ? undefined : hintId}
      onClick={() => void toggleArchive()}
    >
      {active.value() ? 'Archive' : 'Restore'}
    </Button>
  );
  const offlineHint = () => (
    <Show when={!app.online()}>
      <p id={hintId} class={styles.hint}>
        {OFFLINE}
      </p>
    </Show>
  );

  const topicNames = createMemo(() => {
    const names = new Map(app.topics().map((topic) => [topic.id, topic.name]));
    const shown = topics.value();
    return [...shown.topicIds.flatMap((id) => names.get(id) ?? []), ...shown.names];
  });

  return (
    <Switch>
      <Match when={contentOf(props.item)}>
        {(content) => (
          <>
            <Show when={!active.value()}>
              <p class={styles.notice}>
                <Icon name="archive" size="small" />
                This item is archived, so its cards are paused.
              </p>
            </Show>
            <div class={styles.top}>
              <p class={styles.kind}>{KIND_LABELS[content().kind]}</p>
              <Surface class={styles.card}>
                <CardView {...content()} headingLevel={2} />
              </Surface>
            </div>
            <CardStates itemId={props.item.id} archived={props.item.status === 'archived'} />
            <Surface as="section" class={styles.choices}>
              <h2 class="visually-hidden">Level and topics</h2>
              <SegmentedControl
                label="Level"
                options={LEVEL_OPTIONS}
                value={level.value()}
                onChange={(value) => void level.choose(value)}
                disabled={!app.online()}
                description={levelNote(content().kind, level.value())}
              />
              <div class={styles.topics}>
                <p class={styles.fieldLabel}>Topics</p>
                <p class={topicNames().length > 0 ? styles.names : styles.none}>
                  {topicNames().length > 0 ? topicNames().join(', ') : 'No topics yet.'}
                </p>
                <Button
                  variant="secondary"
                  size="small"
                  icon="tag"
                  busy={creatingTopics()}
                  disabled={!app.online()}
                  aria-describedby={app.online() ? undefined : hintId}
                  onClick={() => setEditingTopics(true)}
                >
                  Change topics
                </Button>
              </div>
            </Surface>
            <div class={styles.actions}>
              {archiveButton()}
              {offlineHint()}
            </div>
            <TopicsSheet
              open={editingTopics()}
              onOpenChange={setEditingTopics}
              topicIds={shownTopicIds()}
              saving={topics.saving()}
              onSave={(change) => void saveTopics(change)}
            />
          </>
        )}
      </Match>
      <Match when={true}>
        {/* Stored content that no longer matches its schema: nothing to show or practise. */}
        <Show
          when={active.value() || active.saving()}
          fallback={
            <EmptyState title={UNREADABLE}>
              It is archived, so its cards are not in practice.
            </EmptyState>
          }
        >
          <EmptyState
            title={UNREADABLE}
            action={
              <div class={[styles.actions, styles.centered]}>
                {archiveButton()}
                {offlineHint()}
              </div>
            }
          >
            Archive it to take its cards out of practice.
          </EmptyState>
        </Show>
      </Match>
    </Switch>
  );
}

/** Each card of the item and its state in words, in the order the templates teach. */
function CardStates(props: { itemId: string; archived: boolean }) {
  const app = useApp();
  const library = useLibrary();
  const headingId = createUniqueId();
  const cards = createMemo(() => library.cards([props.itemId]));
  const sorted = () =>
    [...cards()(props.itemId)].sort(
      (a, b) => TEMPLATES.indexOf(a.template) - TEMPLATES.indexOf(b.template),
    );
  return (
    <section class={styles.section} aria-labelledby={headingId}>
      <h2 id={headingId} class={styles.heading}>
        Cards
      </h2>
      <Surface padding="none">
        <Loading fallback={<CardRowsSkeleton />}>
          <Show when={sorted().length > 0} fallback={<p class={styles.row}>No cards yet.</p>}>
            <ul class={styles.cards}>
              <For each={sorted()} keyed={(card) => card.id}>
                {(card) => (
                  <li class={styles.row}>
                    <span class={styles.template}>{TEMPLATE_NAMES[card().template]}</span>
                    <span class={styles.state}>
                      {cardState(card(), props.archived, app.clock())}
                    </span>
                  </li>
                )}
              </For>
            </ul>
          </Show>
        </Loading>
      </Surface>
    </section>
  );
}

/** Discarded from the Inbox: the last draft, and the way back to the Inbox. */
function Discarded(props: { item: Item }) {
  const app = useApp();
  const writes = useWrites();
  const hintId = createUniqueId();
  const [moving, setMoving] = createSignal(false);
  // Read by the handler: the signal shows a new value only after the next flush.
  let inFlight = false;

  const undoMove = (itemId: string) => {
    discardItem(app.store, itemId, app.now()).catch(() => showToast({ message: UNDO_FAILED }));
  };
  const moveBack = async () => {
    if (inFlight || !app.online()) return;
    inFlight = true;
    setMoving(true);
    const itemId = props.item.id;
    try {
      const schedulers = await writes.schedulers();
      await restoreItem(app.store, itemId, app.settings().retention, schedulers, app.now());
      // The listener then finds the item in the Inbox, and the screen says so.
      showToast({
        message: MOVED_TO_INBOX,
        action: { label: 'Undo', onAction: () => undoMove(itemId) },
      });
    } catch {
      writes.failed();
    } finally {
      inFlight = false;
      setMoving(false);
    }
  };

  const kind = () => kindOf(props.item);
  return (
    <>
      <p class={styles.notice}>
        <Icon name="archive" size="small" />
        Discarded from the Inbox. It has no cards.
      </p>
      <div class={styles.top}>
        <Show when={kind()}>{(known) => <p class={styles.kind}>{KIND_LABELS[known()]}</p>}</Show>
        <Surface class={styles.card}>
          <Show
            when={props.item.draft.proposal}
            fallback={<p class={styles.captured}>{props.item.text}</p>}
          >
            {(proposal) => <CardView {...draftContent(proposal())} headingLevel={2} />}
          </Show>
        </Surface>
      </div>
      <div class={styles.actions}>
        <Button
          variant="secondary"
          icon="archive-arrow-up"
          busy={moving()}
          disabled={!app.online() && !moving()}
          aria-describedby={app.online() ? undefined : hintId}
          onClick={() => void moveBack()}
        >
          Move back to the Inbox
        </Button>
        <Show when={!app.online()}>
          <p id={hintId} class={styles.hint}>
            {OFFLINE}
          </p>
        </Show>
      </div>
    </>
  );
}

function CardRowsSkeleton() {
  return (
    <div aria-hidden="true">
      <Repeat count={2}>
        {() => (
          <div class={styles.row}>
            <Skeleton width="35%" />
            <Skeleton width="30%" height="var(--text-small)" />
          </div>
        )}
      </Repeat>
    </div>
  );
}

/** The screen while the item loads: the kind, then the card's shape. */
function ItemSkeleton() {
  return (
    <div class={styles.top} aria-busy="true">
      <span class="visually-hidden" role="status">
        Loading
      </span>
      <Skeleton width="25%" height="var(--text-small)" />
      <Surface class={styles.card}>
        <div class={styles.skeleton}>
          <Skeleton width="55%" height="var(--text-headline)" />
          <Skeleton width="40%" />
          <Skeleton width="90%" class={styles.gapAbove} />
          <Skeleton width="75%" />
          <Skeleton width="60%" />
        </div>
      </Surface>
    </div>
  );
}
