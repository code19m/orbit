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
import { cardsAhead } from '~/data/cards';
import { captureItem, removeItem } from '~/data/items';
import { draftStatus } from '~/domain/draft';
import { LIMITS } from '~/domain/model';
import { letterOf, needsConnection, ownsKeys, SAVE_FAILED, UNDO_FAILED } from '~/features/common';
import { useApp } from '~/features/context';
import { InboxRow } from '~/features/inbox';
import { buildPlan, createFreshCards } from '~/features/practice';
import { VoiceTextField } from '~/features/voice';
import {
  Button,
  ButtonLink,
  Chip,
  ChipRow,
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

/** True when a key press is typing, not a shortcut (screens.md §1, Focus and keyboard). */
function isTyping(event: KeyboardEvent): boolean {
  return event.metaKey || event.ctrlKey || event.altKey || ownsKeys(event);
}

/** Today (screens.md §4): start a session, capture, and see what waits in the Inbox. */
export function Today() {
  return (
    <div class={styles.page}>
      <SessionPanel />
      <CapturePanel />
      <InboxPanel />
    </div>
  );
}

function SessionPanel() {
  const app = useApp();
  const navigate = useNavigate();
  const [topicId, setTopicId] = createSignal<string | undefined>(undefined);

  const fresh = createFreshCards(app, topicId);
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
    if ((event.key === 'Enter' && !onControl) || letterOf(event) === 's') {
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
    <Panel title="Practice" class={styles.session}>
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
          <Stats>
            <Stat label="Due" value={plan().due} />
            <Stat label="New" value={plan().fresh} />
            <Stat label="Time" value={plan().minutes} unit="min" />
          </Stats>
          <Button class={styles.start} shortcut="S" onClick={start}>
            Start
          </Button>
        </Show>
      </div>
    </Panel>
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
      mark={<Hint label="About Capture" text={CAPTURE_HINT} />}
      class={styles.capture}
    >
      <form ref={form} class={styles.captureForm} onSubmit={save}>
        <VoiceTextField
          label="Add a word, phrase or question"
          hideLabel
          placeholder="Word, phrase or question"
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

/** How many of the Inbox's items Today shows; the panel links to the rest. */
const INBOX_ROWS = 4;

/** The Inbox's first items, to check right from here. Hidden while the Inbox is empty. */
function InboxPanel() {
  const app = useApp();
  const first = createMemo(() => app.inbox().slice(0, INBOX_ROWS));
  // A draft whose last attempt was abandoned counts as failed, not as ready.
  const ready = createMemo(
    () => app.inbox().filter((item) => draftStatus(item.draft, app.clock()) === 'ready').length,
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
        <Rows label="Inbox items">
          {/* Keyed by id: a new snapshot updates rows in place, so focus stays put. */}
          <For each={first()} keyed={(item) => item.id}>
            {(item) => <InboxRow item={item()} />}
          </For>
        </Rows>
      </Panel>
    </Show>
  );
}
