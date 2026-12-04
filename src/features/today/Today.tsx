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
import { cardsAhead, newCardsStream } from '~/data/cards';
import { captureItem, removeItem } from '~/data/items';
import { live, type Source } from '~/data/live';
import type { Card } from '~/data/schemas';
import { draftStatus } from '~/domain/draft';
import { LIMITS } from '~/domain/model';
import { needsConnection, SAVE_FAILED } from '~/features/common';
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

/** Undo runs once the toast is gone: the item can still be discarded from the Inbox. */
const UNDO_FAILED = 'Could not undo. You can discard the item in the Inbox.';

/** Widgets that use letter keys themselves, or sit above the screen. */
const OWN_KEYS =
  'input, textarea, select, [contenteditable="true"], [role="dialog"], [role="alertdialog"], [role="menu"], [role="listbox"]';

/** True when a key press is typing, not a shortcut (screens.md §1, Focus and keyboard). */
function isTyping(event: KeyboardEvent): boolean {
  const target = event.target as HTMLElement | null;
  return event.metaKey || event.ctrlKey || event.altKey || target?.closest(OWN_KEYS) != null;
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
  const fresh = () => (topicId() === undefined ? app.practice.fresh() : topicFresh());
  const plan = createMemo(() =>
    buildPlan({
      cards: [...app.practice.due(), ...fresh()],
      topicId: topicId(),
      now: app.clock(),
      session: app.settings().session,
      estimate: app.practice.estimate(),
      schedulers: app.practice.schedulers(),
    }),
  );
  const empty = () => plan().cards.length === 0;
  // New cards wait, but the learner set new cards per session to 0.
  const newCardsOff = () => app.settings().session.newCards === 0 && fresh().length > 0;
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
    if (event.defaultPrevented || event.repeat || isTyping(event)) return;
    const onControl = (event.target as HTMLElement | null)?.closest('a, button') != null;
    if ((event.key === 'Enter' && !onControl) || event.key.toLowerCase() === 's') {
      event.preventDefault();
      start();
    }
  };
  // Listens only while there is a session to start: before the plan is known, a key press
  // has nothing to start.
  createEffect(
    () => !empty(),
    (startable) => {
      if (!startable) return;
      document.addEventListener('keydown', onKey);
      return () => document.removeEventListener('keydown', onKey);
    },
  );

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
              <NothingDue topicId={topicId()} newCardsOff={newCardsOff()} href={href(true)} />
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
 * Nothing to start in the filter. "Practise ahead" when some cards are not due yet; else why
 * not, and a first step. One card is read to know, again when the topic changes.
 */
function NothingDue(props: { topicId: string | undefined; newCardsOff: boolean; href: string }) {
  const app = useApp();
  const anyAhead = createMemo(async () => {
    // Read before the first await, so that a topic change reads again.
    const topicId = props.topicId;
    const cards = await cardsAhead(app.store, app.now(), { topicId, max: 1 });
    return cards.length > 0;
  });
  return (
    <Switch>
      <Match when={anyAhead()}>
        <p class={styles.title}>Nothing is due.</p>
        <p class={styles.mix}>Practise ahead reviews the cards you are closest to forgetting.</p>
        <ButtonLink block variant="secondary" href={props.href} class={styles.start}>
          Practise ahead
        </ButtonLink>
      </Match>
      <Match when={props.newCardsOff}>
        <p class={styles.title}>Nothing is due.</p>
        <p class={styles.mix}>New cards are turned off. You can turn them on in Settings.</p>
      </Match>
      <Match when={props.topicId !== undefined}>
        <p class={styles.title}>No cards in this topic yet.</p>
      </Match>
      <Match when={true}>
        <p class={styles.title}>No cards yet.</p>
        <p class={styles.mix}>Capture something to learn, then approve its card in the Inbox.</p>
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
