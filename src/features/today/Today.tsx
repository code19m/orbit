import { useNavigate } from '@solidjs/router';
import {
  createEffect,
  createMemo,
  createSignal,
  For,
  isPending,
  Loading,
  Match,
  Show,
  Switch,
} from 'solid-js';
import { cardsAhead, NEW_CARDS_LIMIT } from '~/data/cards';
import { captureItem, removeItem } from '~/data/items';
import { LIMITS } from '~/domain/model';
import { topicFilters } from '~/domain/topics';
import { letterOf, needsConnection, ownsKeys, SAVE_FAILED, UNDO_FAILED } from '~/features/common';
import { useApp } from '~/features/context';
import { draftView, InboxRow, WritingStatus } from '~/features/item-row';
import { countWaiting, createFreshCards, orderCards } from '~/features/practice';
import { VoiceTextField } from '~/features/voice';
import {
  Button,
  ButtonLink,
  Chip,
  ChipRow,
  EmptyState,
  Hint,
  Panel,
  Rows,
  Skeleton,
  Stat,
  Stats,
  showToast,
  Tag,
} from '~/ui';
import styles from './Today.module.css';

const CAPTURE_HINT = 'The AI drafts a card from what you save. Check it in the Inbox.';

/** How many of the Inbox's items Today shows; the panel links to the rest. */
const INBOX_ROWS = 4;

/** True when a key press is typing, not a shortcut (screens.md §1, Focus and keyboard). */
function isTyping(event: KeyboardEvent): boolean {
  return event.metaKey || event.ctrlKey || event.altKey || ownsKeys(event);
}

/** Today (screens.md §4): start practice, capture, and see what waits in the Inbox. */
export function Today() {
  return (
    <div class={styles.page}>
      <PracticePanel />
      <CapturePanel />
      <InboxPanel />
    </div>
  );
}

function PracticePanel() {
  const app = useApp();
  const navigate = useNavigate();
  const topics = () => topicFilters(app.topics());
  const [chosen, setChosen] = createSignal<string | undefined>(undefined);
  // A topic deleted meanwhile filters nothing out.
  const topicId = createMemo(() => topics().find((topic) => topic.id === chosen())?.id);

  const fresh = createFreshCards(app, topicId);
  const order = createMemo(() =>
    orderCards({
      cards: [...app.practice.due(), ...fresh()],
      topicId: topicId(),
      now: app.clock(),
      newCards: app.settings().session.newCards,
      schedulers: app.practice.schedulers(),
    }),
  );
  const waiting = createMemo(() => countWaiting(order()));
  // Practice also shows cards that are not due yet, so it can start when the learner has any
  // card. The lists hold only some of them: without one there, a single card is read to know.
  const noneListed = createMemo(() => order().length === 0);
  // Goes up when the connection returns, so a read that failed without it is tried again.
  const connections = createMemo<number>((count = 0) => (app.online() ? count + 1 : count));
  const startable = createMemo((): boolean | Promise<boolean> => {
    if (!noneListed()) return true;
    connections();
    return cardsAhead(app.store, app.now(), { topicId: topicId(), max: 1 }).then(
      // The card is left out when it is damaged, but others may follow it.
      ({ cards, next }) => cards.length > 0 || next !== undefined,
      // Not known, such as offline: practice can be tried, and says there what is wrong.
      () => true,
    );
  });
  // New cards wait, but the learner turned them off.
  const newCardsOff = () => app.settings().session.newCards === 0 && fresh().length > 0;
  /** "7", or "50+" when the list of new cards is cut: more of them wait. */
  const freshCount = () => {
    const count = waiting().fresh;
    return count > 0 && fresh().length >= NEW_CARDS_LIMIT ? `${count}+` : count;
  };

  const start = () => {
    const id = topicId();
    if (startable()) navigate(id === undefined ? '/practice' : `/practice?topic=${id}`);
  };

  // Enter or S starts practice, unless the learner is typing (screens.md §10). Enter on a
  // focused button or link is that control's own action.
  const onKey = (event: KeyboardEvent) => {
    if (event.defaultPrevented || event.repeat || isTyping(event)) return;
    const onControl = (event.target as HTMLElement | null)?.closest('a, button') != null;
    if ((event.key === 'Enter' && !onControl) || letterOf(event) === 's') {
      event.preventDefault();
      start();
    }
  };
  // Listens only while practice can start: before that is known, a key press starts nothing.
  createEffect(
    () => startable(),
    (ready) => {
      if (!ready) return;
      document.addEventListener('keydown', onKey);
      return () => document.removeEventListener('keydown', onKey);
    },
  );

  return (
    <Panel title="Practice" class={styles.practice}>
      <Show when={topics().length > 0}>
        <ChipRow label="Topic" scroll>
          <Chip pressed={topicId() === undefined} onClick={() => setChosen(undefined)}>
            All topics
          </Chip>
          {/* Keyed: a topics update brings new objects, and a rebuilt chip would drop focus. */}
          <For each={topics()} keyed={(topic) => topic.id}>
            {(topic) => (
              <Chip pressed={topicId() === topic().id} onClick={() => setChosen(topic().id)}>
                {topic().name}
              </Chip>
            )}
          </For>
        </ChipRow>
      </Show>

      {/* Another topic shows its own numbers, or that they load, never the last topic's. */}
      <Loading on={topicId()} fallback={<StartSkeleton />}>
        <div class={styles.start} aria-busy={isPending(() => startable()) ? 'true' : undefined}>
          <Show
            when={startable()}
            fallback={<NoCards inTopic={topicId() !== undefined} newCardsOff={newCardsOff()} />}
          >
            <Stats>
              <Stat label="Due" value={waiting().due} />
              <Stat label="New" value={freshCount()} />
            </Stats>
            <Button class={styles.action} shortcut="S" onClick={start}>
              Start practice
            </Button>
          </Show>
        </div>
      </Loading>
    </Panel>
  );
}

/** The numbers and the button while they load, in their shape, so that nothing moves. */
function StartSkeleton() {
  return (
    <div class={styles.start} aria-hidden="true">
      <Stats>
        <Stat label="Due" />
        <Stat label="New" />
      </Stats>
      <Skeleton height="var(--size-button)" class={styles.actionSkeleton} />
    </div>
  );
}

/** Nothing to practise in the filter: why, and a first step. */
function NoCards(props: { inTopic: boolean; newCardsOff: boolean }) {
  return (
    <Switch>
      <Match when={props.newCardsOff}>
        <p class={styles.title}>New cards are off.</p>
        <ButtonLink variant="secondary" href="/settings" class={styles.action}>
          Open Settings
        </ButtonLink>
      </Match>
      <Match when={props.inTopic}>
        <p class={styles.title}>No cards in this topic yet.</p>
      </Match>
      <Match when={true}>
        <div class={styles.first}>
          <EmptyState icon="library" title="No cards yet.">
            Capture something to learn, then approve its card in the Inbox.
          </EmptyState>
        </div>
      </Match>
    </Switch>
  );
}

function CapturePanel() {
  const app = useApp();
  const [text, setText] = createSignal('');
  const [saving, setSaving] = createSignal(false);
  const blank = () => text().trim() === '';
  // Read by the handler: the signal shows a new value only after the next flush.
  let inFlight = false;
  let form: HTMLFormElement | undefined;
  let field: HTMLInputElement | HTMLTextAreaElement | undefined;

  const save = async (event?: SubmitEvent) => {
    event?.preventDefault();
    if (blank() || inFlight || !app.online()) return;
    inFlight = true;
    setSaving(true);
    const saved = text();
    try {
      const id = await captureItem(app.store, { text: saved, source: 'text' }, app.now());
      // Words typed or dictated while saving stay for the next capture.
      if (text() === saved) setText('');
      showToast({
        message: 'Saved. The AI is drafting the card.',
        action: {
          label: 'Undo',
          onAction: () => {
            removeItem(app.store, id).catch(() => showToast({ message: UNDO_FAILED }));
          },
        },
      });
    } catch {
      showToast({ message: SAVE_FAILED });
    } finally {
      inFlight = false;
      setSaving(false);
      // Save turns disabled once the field is empty, which drops its focus: the next capture
      // starts in the field, not on the page, where S would start a session.
      const active = document.activeElement;
      if (active === null || active === document.body || form?.contains(active)) field?.focus();
    }
  };

  return (
    <Panel
      title="Capture"
      mark={<Hint about="Capture" text={CAPTURE_HINT} />}
      class={styles.capture}
    >
      <form ref={form} class={styles.captureForm} onSubmit={save}>
        <VoiceTextField
          label="Add a word, phrase or question"
          hideLabel
          placeholder="Word or question"
          value={text()}
          onChange={setText}
          ref={(node) => {
            field = node;
          }}
          maxLength={LIMITS.itemText}
          enterKeyHint="done"
          description={app.online() ? undefined : needsConnection('Saving')}
          class={styles.captureField}
        />
        <Button
          type="submit"
          variant="secondary"
          size="medium"
          busy={saving()}
          disabled={blank() || !app.online()}
          class={styles.save}
        >
          Save
        </Button>
      </form>
    </Panel>
  );
}

/** The Inbox's first items, to open right from here. Hidden while the Inbox is empty. */
function InboxPanel() {
  const app = useApp();
  const first = createMemo(() => app.inbox().slice(0, INBOX_ROWS));
  // Counted as the rows show them: a card that could not be read has failed.
  const ready = createMemo(
    () => app.inbox().filter((item) => draftView(item, app.clock()).state === 'ready').length,
  );
  return (
    <Show when={first().length > 0}>
      <Panel
        title="Inbox"
        mark={
          <Show when={ready() > 0}>
            <Tag tone="accent">{ready()} ready</Tag>
          </Show>
        }
        action={
          <ButtonLink href="/inbox" variant="ghost" size="small">
            Open Inbox
          </ButtonLink>
        }
        padding="none"
        class={styles.inbox}
      >
        <WritingStatus />
        <Rows label="Inbox items">
          {/* Keyed by id: a new snapshot updates rows in place, so focus stays put. */}
          <For each={first()} keyed={(item) => item.id}>
            {(item) => <InboxRow item={item()} untagged />}
          </For>
        </Rows>
      </Panel>
    </Show>
  );
}
