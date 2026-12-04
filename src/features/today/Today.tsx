import { useNavigate } from '@solidjs/router';
import { createMemo, createSignal, For, isPending, Loading, onCleanup, Show } from 'solid-js';
import { cardsAhead, newCardsStream } from '~/data/cards';
import { captureItem, removeItem } from '~/data/items';
import { live, type Source } from '~/data/live';
import type { Card } from '~/data/schemas';
import { LIMITS } from '~/domain/model';
import { NEEDS_CONNECTION, SAVE_FAILED } from '~/features/common';
import { useApp } from '~/features/context';
import { buildPlan, mixLabel, sizeLabel } from '~/features/practice';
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

/** No topic chosen: the app-wide list of new cards is used instead. */
const NO_CARDS: Source<Card[]> = (next) => {
  next([]);
  return () => {};
};

/** True when a key press is typing, not a shortcut (screens.md §1, Focus and keyboard). */
function isTyping(event: KeyboardEvent): boolean {
  const target = event.target as HTMLElement | null;
  return (
    event.metaKey ||
    event.ctrlKey ||
    event.altKey ||
    target?.closest('input, textarea, select, [contenteditable="true"], [role="dialog"]') != null
  );
}

/** Today (screens.md §4): start a session, capture, and see what waits in the Inbox. */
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
  const [topicId, setTopicId] = createSignal<string | undefined>(undefined);

  // A topic's new cards come from their own query: the app-wide list holds only the oldest.
  const topicFresh = live(() => {
    const id = topicId();
    return id === undefined ? NO_CARDS : newCardsStream(app.store, id);
  });
  const plan = createMemo(() =>
    buildPlan({
      cards: [
        ...app.practice.due(),
        ...(topicId() === undefined ? app.practice.fresh() : topicFresh()),
      ],
      topicId: topicId(),
      now: app.clock(),
      session: app.settings().session,
      estimate: app.practice.estimate(),
      schedulers: app.practice.schedulers(),
    }),
  );
  const empty = () => plan().cards.length === 0;
  const href = (ahead: boolean) => {
    const query = new URLSearchParams();
    const id = topicId();
    if (id !== undefined) query.set('topic', id);
    if (ahead) query.set('ahead', '1');
    const search = query.toString();
    return search ? `/practice?${search}` : '/practice';
  };

  const start = () => {
    if (!empty()) navigate(href(false));
  };

  // Enter or S starts the session, unless the learner is typing (screens.md §10). Enter on a
  // focused button or link is that control's own action.
  const onKey = (event: KeyboardEvent) => {
    if (event.defaultPrevented || event.repeat || isTyping(event) || empty()) return;
    const onControl = (event.target as HTMLElement | null)?.closest('a, button') != null;
    if ((event.key === 'Enter' && !onControl) || event.key.toLowerCase() === 's') {
      event.preventDefault();
      start();
    }
  };
  document.addEventListener('keydown', onKey);
  onCleanup(() => document.removeEventListener('keydown', onKey));

  return (
    <Surface as="section" class={styles.session}>
      <Show when={app.topics().length > 0}>
        <ChipRow label="Topic" scroll>
          <Chip pressed={topicId() === undefined} onClick={() => setTopicId(undefined)}>
            All topics
          </Chip>
          <For each={app.topics()}>
            {(topic) => (
              <Chip pressed={topicId() === topic.id} onClick={() => setTopicId(topic.id)}>
                {topic.name}
              </Chip>
            )}
          </For>
        </ChipRow>
      </Show>

      <div class={styles.summary} aria-busy={isPending(() => plan()) ? 'true' : undefined}>
        <Show
          when={!empty()}
          fallback={
            <Loading fallback={<Skeleton width="60%" height="var(--text-title)" />}>
              <NothingDue topicId={topicId()} href={href(true)} />
            </Loading>
          }
        >
          <p class={styles.size}>{sizeLabel(plan())}</p>
          <p class={styles.mix}>{mixLabel(plan())}</p>
          <Button block class={styles.start} onClick={start}>
            Start
          </Button>
        </Show>
      </div>
    </Surface>
  );
}

/**
 * Nothing due in the filter: "Practise ahead" when some cards are not due yet, else a first
 * step. Cards ahead are read once, only when this shows.
 */
function NothingDue(props: { topicId: string | undefined; href: string }) {
  const app = useApp();
  const ahead = createMemo(async () => {
    const cards = await cardsAhead(app.store, app.now());
    const topicId = props.topicId;
    return topicId === undefined ? cards : cards.filter((card) => card.topicIds.includes(topicId));
  });
  return (
    <Show
      when={ahead().length > 0}
      fallback={
        <Show
          when={props.topicId === undefined}
          fallback={<p class={styles.title}>No cards in this topic yet.</p>}
        >
          <p class={styles.title}>No cards yet.</p>
          <p class={styles.mix}>Capture something to learn, then approve its card in the Inbox.</p>
        </Show>
      }
    >
      <p class={styles.title}>Nothing is due.</p>
      <p class={styles.mix}>Practise ahead reviews the cards you are closest to forgetting.</p>
      <ButtonLink block variant="secondary" href={props.href} class={styles.start}>
        Practise ahead
      </ButtonLink>
    </Show>
  );
}

function QuickCapture() {
  const app = useApp();
  const [text, setText] = createSignal('');
  const [saving, setSaving] = createSignal(false);
  const blank = () => text().trim() === '';
  // Read by the handler: the signal shows a new value only after the next flush.
  let inFlight = false;

  const save = async (event?: SubmitEvent) => {
    event?.preventDefault();
    if (blank() || inFlight || !app.online()) return;
    inFlight = true;
    setSaving(true);
    try {
      const id = await captureItem(app.store, { text: text(), source: 'text' }, app.now());
      setText('');
      showToast({
        message: 'Saved. The AI is drafting the card.',
        action: {
          label: 'Undo',
          onAction: () => {
            removeItem(app.store, id).catch(() => showToast({ message: SAVE_FAILED }));
          },
        },
      });
    } catch {
      showToast({ message: SAVE_FAILED });
    } finally {
      inFlight = false;
      setSaving(false);
    }
  };

  return (
    <section class={styles.capture} aria-labelledby="quick-capture">
      <h2 id="quick-capture" class={styles.heading}>
        Capture
      </h2>
      <form class={styles.captureForm} onSubmit={save}>
        <VoiceTextField
          label="Add a word, phrase or question"
          hideLabel
          placeholder="Add a word, phrase or question"
          value={text()}
          onChange={setText}
          maxLength={LIMITS.itemText}
          enterKeyHint="done"
          description={
            app.online()
              ? 'The AI drafts a card for you. Check it in the Inbox when you have time.'
              : `Saving waits for the connection. ${NEEDS_CONNECTION}`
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
    for (const item of app.inbox()) {
      if (item.draft.state === 'ready') ready += 1;
      else if (item.draft.state !== 'failed') writing += 1;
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
