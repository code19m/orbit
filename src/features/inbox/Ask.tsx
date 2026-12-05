import { createUniqueId, For, Match, Show, Switch } from 'solid-js';
import { LIMITS } from '~/domain/model';
import { needsConnection } from '~/features/common';
import { VoiceTextField } from '~/features/voice';
import { Button, Icon, ShimmerText } from '~/ui';
import styles from './Ask.module.css';
import {
  ADDED_TO_NOTES,
  CARD_CHANGED,
  type Conversation,
  NO_CHANGE,
  type Turn,
} from './conversation';

const PROMPT = 'Ask about this card, or ask for a change';
const FIX_FIRST = 'Fix the card first to ask for a change.';
const STOPPED = 'Stopped.';

export interface AskSectionProps {
  conversation: Conversation;
  /** The card passes its checks, so the AI can change it. */
  canChange: boolean;
  /** Another write is running, such as the approval. */
  disabled: boolean;
  online: boolean;
}

/**
 * Ask the AI (screens.md §6, item step 3): the thread of questions and changes, then the
 * composer. ⌘/Ctrl+Enter in the composer asks; it never approves the card.
 */
export function AskSection(props: AskSectionProps) {
  const headingId = createUniqueId();
  const chat = () => props.conversation;
  let field: HTMLInputElement | HTMLTextAreaElement | undefined;

  const blank = () => chat().text().trim() === '';
  const ready = () => props.online && !props.disabled && chat().running() === null;
  const hint = () => {
    if (!props.online) return needsConnection('Asking the AI');
    return props.canChange ? undefined : FIX_FIRST;
  };

  // Sending empties the composer, which turns its buttons off: the learner stays in the field.
  const send = (mode: 'ask' | 'change') => {
    if (!ready()) return;
    chat().send(mode);
    field?.focus();
  };
  const ask = (event?: Event) => {
    event?.preventDefault();
    send('ask');
  };
  /** After a turn's own button goes away (Stop, Try again, Add to notes). */
  const backToComposer = () => queueMicrotask(() => field?.focus());
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key !== 'Enter' || !(event.metaKey || event.ctrlKey) || event.isComposing) return;
    // The screen's own ⌘/Ctrl+Enter approves; from the composer it asks instead.
    event.preventDefault();
    ask();
  };

  return (
    <section class={styles.ask} aria-labelledby={headingId}>
      <h2 id={headingId} class={styles.label}>
        Ask the AI
      </h2>
      {/* Each piece of news is a new node, so the same words twice are read twice. */}
      <p class="visually-hidden" role="status">
        <Show when={chat().news()} keyed>
          {(news) => <span>{news.text}</span>}
        </Show>
      </p>
      <Show when={chat().turns().length > 0}>
        <ol class={styles.thread} aria-label="Questions and changes">
          <For each={chat().turns()} keyed={(turn) => turn.id}>
            {(turn) => (
              <TurnView
                turn={turn()}
                online={props.online}
                busy={chat().running() !== null}
                disabled={props.disabled}
                locked={props.disabled || chat().running() === 'change'}
                onStop={() => {
                  chat().stop();
                  backToComposer();
                }}
                onRetry={() => {
                  chat().retry(turn().id);
                  backToComposer();
                }}
                onAddToNotes={() => {
                  chat().addToNotes(turn().id);
                  backToComposer();
                }}
              />
            )}
          </For>
        </ol>
      </Show>
      <form class={styles.composer} onSubmit={ask} onKeyDown={onKeyDown}>
        <VoiceTextField
          label={PROMPT}
          hideLabel
          placeholder={PROMPT}
          multiline
          rows={2}
          value={chat().text()}
          onChange={(text) => chat().setText(text)}
          maxLength={LIMITS.aiRequest}
          disabled={props.disabled}
          ref={(node) => {
            field = node;
          }}
        />
        <div class={styles.actions}>
          <Button
            type="submit"
            variant="secondary"
            size="medium"
            icon="message"
            disabled={!ready() || blank()}
          >
            Ask
          </Button>
          <Button
            variant="secondary"
            size="medium"
            icon="sparkle"
            disabled={!ready() || blank() || !props.canChange}
            onClick={() => send('change')}
          >
            Change the card
          </Button>
        </div>
        <Show when={hint()}>{(text) => <p class={styles.hint}>{text()}</p>}</Show>
      </form>
    </section>
  );
}

function TurnView(props: {
  turn: Turn;
  online: boolean;
  busy: boolean;
  /** Another write is running, such as the approval: no request starts. */
  disabled: boolean;
  /** The card cannot change now: it is being approved, or the AI is changing it. */
  locked: boolean;
  onStop: () => void;
  onRetry: () => void;
  onAddToNotes: () => void;
}) {
  const answered = () => (props.turn.state === 'answered' ? props.turn : undefined);
  const failed = () => (props.turn.state === 'failed' ? props.turn : undefined);
  return (
    <li class={styles.turn}>
      <p class={styles.request}>
        <Show
          when={props.turn.mode === 'change'}
          fallback={<span class="visually-hidden">You asked:</span>}
        >
          <Icon name="sparkle" size="small" />
          <span class="visually-hidden">You asked for a change:</span>
        </Show>{' '}
        {props.turn.text}
      </p>
      <div class={styles.reply}>
        <Switch>
          <Match when={props.turn.state === 'pending'}>
            <div class={styles.pending}>
              <ShimmerText>
                {props.turn.mode === 'ask' ? 'Writing the answer' : 'Changing the card'}
              </ShimmerText>
              <Button variant="ghost" size="small" icon="stop" onClick={() => props.onStop()}>
                Stop
              </Button>
            </div>
          </Match>
          <Match when={answered()}>
            {(turn) => (
              <>
                <p class={styles.answer}>{turn().answer}</p>
                <Show
                  when={turn().added}
                  fallback={
                    <Button
                      class={styles.action}
                      variant="ghost"
                      size="small"
                      icon="plus"
                      disabled={props.locked}
                      onClick={() => props.onAddToNotes()}
                    >
                      Add to notes
                    </Button>
                  }
                >
                  <p class={styles.done}>
                    <Icon name="check" size="small" />
                    {ADDED_TO_NOTES}
                  </p>
                </Show>
              </>
            )}
          </Match>
          <Match when={props.turn.state === 'changed'}>
            <p class={styles.done}>
              <Icon name="check" size="small" />
              {CARD_CHANGED}
            </p>
          </Match>
          <Match when={props.turn.state === 'unchanged'}>
            <p class={styles.note}>{NO_CHANGE}</p>
          </Match>
          <Match when={props.turn.state === 'stopped'}>
            <p class={styles.note}>{STOPPED}</p>
          </Match>
          <Match when={failed()}>
            {(turn) => (
              <>
                <p class={styles.note}>{turn().message}</p>
                <Button
                  class={styles.action}
                  variant="ghost"
                  size="small"
                  icon="refresh"
                  disabled={!props.online || props.busy || props.disabled}
                  onClick={() => props.onRetry()}
                >
                  Try again
                </Button>
              </>
            )}
          </Match>
        </Switch>
      </div>
    </li>
  );
}
