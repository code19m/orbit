import { useNavigate } from '@solidjs/router';
import type { JSX } from '@solidjs/web';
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
import { draftStatus } from '~/domain/draft';
import { LIMITS } from '~/domain/model';
import { topicFilters } from '~/domain/topics';
import { letterOf, needsConnection, ownsKeys, SAVE_FAILED, UNDO_FAILED } from '~/features/common';
import { useApp } from '~/features/context';
import { countWaiting, createFreshCards, orderCards } from '~/features/practice';
import { VoiceTextField } from '~/features/voice';
import {
  Button,
  ButtonLink,
  Chip,
  ChipRow,
  ListRowLink,
  ShimmerText,
  Skeleton,
  Surface,
  showToast,
} from '~/ui';
import styles from './Today.module.css';

/** True when a key press is typing, not a shortcut (screens.md §1, Focus and keyboard). */
function isTyping(event: KeyboardEvent): boolean {
  return event.metaKey || event.ctrlKey || event.altKey || ownsKeys(event);
}

/** Today (screens.md §4): start practice, capture, and see what waits in the Inbox. */
export function Today() {
  return (
    <div class={styles.page}>
      <h2 class="visually-hidden">Practice</h2>
      <SessionCard />
      <QuickCapture />
      <InboxRow />
    </div>
  );
}

function SessionCard() {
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
    <Surface as="section" class={styles.session}>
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
      <Loading on={topicId()} fallback={<SummarySkeleton />}>
        <div class={styles.summary} aria-busy={isPending(() => startable()) ? 'true' : undefined}>
          <Show
            when={startable()}
            fallback={<NoCards inTopic={topicId() !== undefined} newCardsOff={newCardsOff()} />}
          >
            <dl class={styles.counts}>
              <Count label="Due">{waiting().due}</Count>
              <Count label="New">
                {waiting().fresh}
                {/* The list of new cards is cut: more of them wait. */}
                {waiting().fresh > 0 && fresh().length >= NEW_CARDS_LIMIT ? '+' : ''}
              </Count>
            </dl>
            <Button block class={styles.start} onClick={start}>
              Start practice
            </Button>
          </Show>
        </div>
      </Loading>
    </Surface>
  );
}

/** One of the numbers on the session card. */
function Count(props: { label: string; children: JSX.Element }) {
  return (
    <div class={styles.count}>
      <dt>{props.label}</dt>
      <dd>{props.children}</dd>
    </div>
  );
}

/** The numbers and the button while they load, in their shape, so that nothing moves. */
function SummarySkeleton() {
  return (
    <div class={styles.summary} aria-hidden="true">
      <dl class={styles.counts}>
        <For each={['Due', 'New']}>
          {(label) => (
            <Count label={label}>
              {/* As high as the line of the number. */}
              <Skeleton width="2ch" height="calc(1em * var(--leading-tight))" />
            </Count>
          )}
        </For>
      </dl>
      <Skeleton height="var(--size-button)" class={styles.startSkeleton} />
    </div>
  );
}

/** Nothing to practise in the filter: why, and a first step. */
function NoCards(props: { inTopic: boolean; newCardsOff: boolean }) {
  return (
    <Switch>
      <Match when={props.newCardsOff}>
        <p class={styles.title}>New cards are off.</p>
        <ButtonLink block variant="secondary" href="/settings" class={styles.start}>
          Open Settings
        </ButtonLink>
      </Match>
      <Match when={props.inTopic}>
        <p class={styles.title}>No cards in this topic yet.</p>
      </Match>
      <Match when={true}>
        <p class={styles.title}>No cards yet.</p>
        <p class={styles.hint}>Capture something to learn, then approve its card in the Inbox.</p>
      </Match>
    </Switch>
  );
}

function QuickCapture() {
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
    <section class={styles.capture} aria-labelledby="quick-capture">
      <h2 id="quick-capture" class={styles.heading}>
        Capture
      </h2>
      <form ref={form} class={styles.captureForm} onSubmit={save}>
        <VoiceTextField
          label="Add a word, phrase or question"
          hideLabel
          placeholder="Add a word, phrase or question"
          value={text()}
          onChange={setText}
          ref={(node) => {
            field = node;
          }}
          maxLength={LIMITS.itemText}
          enterKeyHint="done"
          description={
            app.online()
              ? 'The AI drafts a card for you. Check it in the Inbox when you have time.'
              : needsConnection('Saving')
          }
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
    </section>
  );
}

function InboxRow() {
  const app = useApp();
  const counts = createMemo(() => {
    let ready = 0;
    let writing = 0;
    const now = app.clock();
    for (const item of app.inbox()) {
      // A draft whose last attempt was abandoned counts as failed, not as being written.
      const state = draftStatus(item.draft, now);
      if (state === 'ready') ready += 1;
      else if (state !== 'failed') writing += 1;
    }
    return { ready, writing };
  });
  const label = () => {
    const { ready } = counts();
    if (ready === 0) return 'Inbox';
    return ready === 1 ? '1 card ready to check' : `${ready} cards ready to check`;
  };
  return (
    <Show when={app.inbox().length > 0}>
      <Surface padding="none">
        <ListRowLink
          href="/inbox"
          icon="inbox"
          detail={
            counts().writing > 0 ? (
              <ShimmerText>{`${counts().writing} being written`}</ShimmerText>
            ) : undefined
          }
        >
          {label()}
        </ListRowLink>
      </Surface>
    </Show>
  );
}
