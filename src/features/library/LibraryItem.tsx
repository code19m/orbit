import { useParams } from '@solidjs/router';
import {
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
import { archiveItem, changeLevel, discardItem, restoreItem, setTopics } from '~/data/items';
import { live } from '~/data/live';
import { type Item, itemContent, type KindContent } from '~/data/schemas';
import type { Proposal } from '~/domain/content';
import { type Level, TEMPLATES } from '~/domain/model';
import { topicIdsFor } from '~/domain/topics';
import { CardPanel, CardView, LEVEL_OPTIONS, levelHint } from '~/features/card';
import { Failed, needsConnection, SAVE_FAILED, UNDO_FAILED, Waiting } from '~/features/common';
import { useApp } from '~/features/context';
import { cardState, kindOf, TEMPLATE_NAMES, useLibrary } from '~/features/library-session';
import {
  Button,
  ButtonLink,
  Columns,
  dismissToast,
  EmptyState,
  Hint,
  Icon,
  type IconName,
  Panel,
  SegmentedControl,
  Skeleton,
  Surface,
  showToast,
  Tag,
} from '~/ui';
import { createChoice } from './choice';
import { ItemCard } from './ItemCard';
import styles from './LibraryItem.module.css';
import { TopicsSheet } from './TopicsSheet';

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
const PAUSED_BY_LEVEL =
  'The Recognize level does not practise every card. Choose Master to practise the paused one again.';

/** Library item (screens.md §8): the card, its cards' states, and what can change. */
export function LibraryItem() {
  const app = useApp();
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
              <Failed
                title="Could not load this item."
                error={error()}
                online={app.online()}
                onRetry={reset}
              />
            )}
          >
            <Loading
              fallback={
                <Waiting>
                  <ItemSkeleton />
                </Waiting>
              }
            >
              <ItemScreen id={id} />
            </Loading>
          </Errored>
        )}
      </Show>
    </div>
  );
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
  const library = useLibrary();
  // Its own listener: one read when the screen opens, then changes from any device.
  const item = live(() => library.item(props.id));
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
          <Elsewhere about="library" title={GONE} href="/library" icon="arrow-left">
            Back to Library
          </Elsewhere>
        </Match>
        <Match when={item()?.status === 'inbox'}>
          <Elsewhere
            about="inbox"
            title={IN_INBOX}
            href={`/inbox/${encodeURIComponent(props.id)}`}
            icon="inbox"
          >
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
function Elsewhere(props: {
  about: IconName;
  title: string;
  href: string;
  icon: IconName;
  children: string;
}) {
  return (
    <EmptyState
      icon={props.about}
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
  const library = useLibrary();
  const writes = useWrites();
  const hintId = createUniqueId();
  const topicsId = createUniqueId();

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
  const topicIds = createChoice<readonly string[]>({
    stored: () => props.item.topicIds,
    snapshot: () => props.item,
    write: async (value) => {
      const schedulers = await writes.schedulers();
      const retention = app.settings().retention;
      await setTopics(app.store, props.item.id, value, retention, schedulers, app.now());
    },
    onError: writes.failed,
  });

  const [editingTopics, setEditingTopics] = createSignal(false);
  const saveTopics = async (value: readonly string[]) => {
    if (await topicIds.choose(value)) setEditingTopics(false);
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
    // The toast of the last Archive or Restore: its Undo would only repeat this change.
    const last = library.archiveToast(itemId);
    if (last !== undefined) dismissToast(last);
    library.setArchiveToast(itemId, undefined);
    if (!(await active.choose(!archiving))) return;
    const toastId = showToast({
      message: archiving ? ARCHIVED : RESTORED,
      action: { label: 'Undo', onAction: () => undoArchive(itemId, archiving) },
    });
    library.setArchiveToast(itemId, toastId);
  };

  const archiveButton = () => (
    <Button
      variant="secondary"
      block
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
    const { kind } = props.item;
    const shown = new Set(kind ? topicIdsFor(kind, topicIds.value()) : []);
    return app.topics().flatMap((topic) => (shown.has(topic.id) ? topic.name : []));
  });

  return (
    <Switch>
      <Match when={itemContent(props.item)}>
        {(content) => (
          <Columns
            aside={
              <>
                <CardStates itemId={props.item.id} archived={props.item.status === 'archived'} />
                <Panel title="Level and topics" hideTitle>
                  <SegmentedControl
                    label="Level"
                    hint={<Hint about="Level" text={levelHint(content().kind)} />}
                    options={LEVEL_OPTIONS}
                    value={level.value()}
                    onChange={(value) => void level.choose(value)}
                    disabled={!app.online()}
                  />
                  <div class={styles.topics}>
                    <p id={topicsId} class={styles.fieldLabel}>
                      Topics
                    </p>
                    <Show
                      when={topicNames().length > 0}
                      fallback={<p class={styles.none}>No topics yet.</p>}
                    >
                      <ul class={styles.names} aria-labelledby={topicsId}>
                        <For each={topicNames()} keyed={(name) => name}>
                          {(name) => (
                            <li>
                              <Tag>{name()}</Tag>
                            </li>
                          )}
                        </For>
                      </ul>
                    </Show>
                    {/* Words and grammar are always English: only a question has topics to choose. */}
                    <Show when={content().kind === 'question'}>
                      <Button
                        variant="secondary"
                        size="small"
                        icon="tag"
                        disabled={!app.online()}
                        aria-describedby={app.online() ? undefined : hintId}
                        onClick={() => setEditingTopics(true)}
                      >
                        Change topics
                      </Button>
                    </Show>
                  </div>
                </Panel>
                <div class={styles.actions}>
                  {archiveButton()}
                  {offlineHint()}
                </div>
                <TopicsSheet
                  open={editingTopics()}
                  onOpenChange={setEditingTopics}
                  topicIds={topicIds.value()}
                  saving={topicIds.saving()}
                  onSave={(value) => void saveTopics(value)}
                />
              </>
            }
          >
            <Show when={!active.value()}>
              <p class={styles.notice}>
                <Icon name="archive" size="small" />
                This item is archived, so its cards are paused.
              </p>
            </Show>
            <ItemCard item={props.item} content={content()} offlineHintId={hintId} />
          </Columns>
        )}
      </Match>
      <Match when={true}>
        {/* Stored content that no longer matches its schema: nothing to show or practise. */}
        <Show
          when={active.value() || active.saving()}
          fallback={
            <EmptyState icon="alert" title={UNREADABLE}>
              It is archived, so its cards are not in practice.
            </EmptyState>
          }
        >
          <EmptyState
            icon="alert"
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

/** When each card of the item comes back, in the order the templates teach. */
function CardStates(props: { itemId: string; archived: boolean }) {
  const app = useApp();
  const library = useLibrary();
  const cards = createMemo(() => library.cards([props.itemId]));
  const sorted = () =>
    [...cards()(props.itemId)].sort(
      (a, b) => TEMPLATES.indexOf(a.template) - TEMPLATES.indexOf(b.template),
    );
  // An active item's card is paused only when its level no longer needs it (domain/cards.ts).
  const pausedByLevel = () => !props.archived && sorted().some((card) => card.suspended);
  return (
    <Panel
      title="Next review"
      mark={
        <Loading>
          <Show when={pausedByLevel()}>
            <Hint about="paused cards" text={PAUSED_BY_LEVEL} />
          </Show>
        </Loading>
      }
    >
      <Loading
        fallback={
          <Show when={app.online()} fallback={<p class={styles.none}>Needs a connection.</p>}>
            <CardStatesSkeleton />
          </Show>
        }
      >
        <Show when={sorted().length > 0} fallback={<p class={styles.none}>No cards yet.</p>}>
          <dl class={styles.states}>
            <For each={sorted()} keyed={(card) => card.id}>
              {(card) => (
                <div class={styles.state}>
                  <dt class={styles.template}>{TEMPLATE_NAMES[card().template]}</dt>
                  <dd class={styles.due}>{cardState(card(), app.clock())}</dd>
                </div>
              )}
            </For>
          </dl>
        </Show>
      </Loading>
    </Panel>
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

  return (
    <Columns
      aside={
        <div class={styles.actions}>
          <Button
            variant="secondary"
            block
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
      }
    >
      <p class={styles.notice}>
        <Icon name="archive" size="small" />
        Discarded from the Inbox. It has no cards.
      </p>
      <CardPanel kind={kindOf(props.item) ?? undefined}>
        <Show
          when={props.item.draft.proposal}
          fallback={<p class={styles.captured}>{props.item.text}</p>}
        >
          {(proposal) => <CardView {...draftContent(proposal())} headingLevel={2} />}
        </Show>
      </CardPanel>
    </Columns>
  );
}

function CardStatesSkeleton() {
  return (
    <div class={styles.states} aria-hidden="true">
      <Repeat count={2}>
        {() => (
          <div class={styles.state}>
            <Skeleton width="45%" />
            <Skeleton width="25%" />
          </div>
        )}
      </Repeat>
    </div>
  );
}

/** The screen while the item loads: the card's shape, and the panel beside it. */
function ItemSkeleton() {
  return (
    <div aria-busy="true">
      <span class="visually-hidden" role="status">
        Loading
      </span>
      <Columns
        aside={
          <Surface>
            <CardStatesSkeleton />
          </Surface>
        }
      >
        <CardPanel>
          <div class={styles.skeleton}>
            <Skeleton width="55%" height="var(--text-headline)" />
            <Skeleton width="40%" />
            <Skeleton width="90%" class={styles.gapAbove} />
            <Skeleton width="75%" />
            <Skeleton width="60%" />
          </div>
        </CardPanel>
      </Columns>
    </div>
  );
}
