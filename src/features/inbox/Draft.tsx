import type { JSX } from '@solidjs/web';
import {
  createEffect,
  createUniqueId,
  For,
  Match,
  onCleanup,
  onSettled,
  Show,
  Switch,
} from 'solid-js';
import type { CardContent } from '~/domain/edit';
import { CardEditor, CardView, type FamilyMember, focusFirstIssue } from '~/features/card';
import { needsConnection } from '~/features/common';
import { Button, Icon, ShimmerText, Skeleton, Surface } from '~/ui';
import type { DraftView } from './draft-view';
import styles from './InboxItem.module.css';

/** Messages from screens.md §11. */
export const CHANGED = 'This item changed on another device. Check the new draft.';
const SAVED_ON_APPROVE = 'Your changes are saved when you approve.';

export interface DraftSectionProps {
  view: DraftView;
  /** The card with the learner's edits; undefined until the draft is ready. */
  card: CardContent | undefined;
  /** The fields are open for editing. */
  editing: boolean;
  /** The card differs from the AI's draft. */
  edited: boolean;
  /** The card passes its checks (domain/edit.ts), so editing can end. */
  valid: boolean;
  /** Editing waits, such as while the item is being approved. */
  locked: boolean;
  /** Parts the AI just changed, highlighted until the next edit. */
  changed: ReadonlySet<string>;
  familyAction?: ((member: FamilyMember) => JSX.Element) | undefined;
  familyHint?: string | undefined;
  onEdit: () => void;
  onDone: () => void;
  onChange: (card: CardContent) => void;
  changedElsewhere: boolean;
  retrying: boolean;
  online: boolean;
  onRetry: () => void;
  /** Shown under the card, such as the offer to split a question. */
  children?: JSX.Element;
}

/**
 * The draft (screens.md §6, item step 2): the card as it will look, or its fields while the
 * learner edits it. Edits stay on this screen and are saved with Approve.
 */
export function DraftSection(props: DraftSectionProps) {
  const headingId = createUniqueId();
  let heading: HTMLHeadingElement | undefined;
  let notice: HTMLParagraphElement | undefined;
  let editButton: HTMLButtonElement | undefined;
  let editor: HTMLDivElement | undefined;
  // The control last in use in this section, forgotten once the learner moves focus to the
  // page: only focus that went away with it is brought back.
  let lastFocused: Element | null = null;
  const focusLost = () =>
    document.activeElement === null || document.activeElement === document.body;

  // The draft can change under the learner: a new one from another device closes the fields
  // they type in, and a draft written again hides the card. Focus that went with them lands
  // on the notice that says so, else on the heading, not on the page. Focus the learner has
  // put elsewhere stays there.
  createEffect(
    () => [props.view, props.card, props.editing],
    () => {
      queueMicrotask(() => {
        if (!focusLost() || lastFocused === null || lastFocused.isConnected) return;
        lastFocused = null;
        (notice?.isConnected ? notice : heading)?.focus();
      });
    },
  );
  // Focus the learner moved to the page, from here or from anywhere, is theirs: a control that
  // goes away later did not take it. A control removed or turned off sends focus to the page
  // too, and Chromium reports a removal as focus leaving, so this looks once the change is done.
  const forgetOnPageFocus = (event: FocusEvent) => {
    const left = event.target;
    queueMicrotask(() => {
      const moved = left instanceof Element && left.isConnected && !left.matches(':disabled');
      if (moved && focusLost()) lastFocused = null;
    });
  };
  document.addEventListener('focusout', forgetOnPageFocus);
  onCleanup(() => document.removeEventListener('focusout', forgetOnPageFocus));
  const failed = () =>
    props.view.state === 'failed' || props.view.state === 'waiting' ? props.view : undefined;

  // Done leaves the fields only once the card passes: else it goes to the first message.
  const done = () => {
    if (!props.valid) {
      if (editor) focusFirstIssue(editor);
      return;
    }
    props.onDone();
    // The fields leave the page; focus goes back to Edit card, not to the page.
    queueMicrotask(() => editButton?.focus());
  };

  return (
    <section
      class={styles.draft}
      aria-labelledby={headingId}
      onFocusIn={(event) => {
        lastFocused = event.target as Element;
      }}
    >
      <div class={styles.head}>
        <h2
          id={headingId}
          class={styles.label}
          tabindex={-1}
          ref={(node) => {
            heading = node;
          }}
        >
          Draft
        </h2>
        <Show when={props.card}>
          <Show
            when={props.editing}
            fallback={
              <Button
                ref={(node: HTMLButtonElement) => {
                  editButton = node;
                }}
                variant="ghost"
                size="small"
                icon="pencil"
                disabled={props.locked}
                onClick={() => props.onEdit()}
              >
                Edit card
              </Button>
            }
          >
            {/* Edit card is off while editing waits, so Done waits too: it would leave focus
                nowhere. */}
            <Button
              variant="ghost"
              size="small"
              icon="check"
              disabled={props.locked}
              onClick={done}
            >
              Done
            </Button>
          </Show>
        </Show>
      </div>
      <Show when={props.changedElsewhere}>
        <p
          class={styles.notice}
          tabindex={-1}
          ref={(node) => {
            notice = node;
          }}
        >
          <Icon name="refresh" size="small" />
          {CHANGED}
        </p>
      </Show>
      <Show when={props.card !== undefined && (props.editing || props.edited)}>
        <p class={styles.hint}>{SAVED_ON_APPROVE}</p>
      </Show>
      <Switch>
        <Match when={props.card}>
          {(card) => (
            <>
              <Surface class={styles.card}>
                <Show
                  when={props.editing}
                  fallback={
                    <CardView
                      {...card()}
                      headingLevel={3}
                      changed={props.changed}
                      familyAction={props.familyAction}
                      familyHint={props.familyHint}
                    />
                  }
                >
                  <EditorPanel
                    ref={(node) => {
                      editor = node;
                    }}
                    card={card()}
                    disabled={props.locked}
                    onChange={props.onChange}
                  />
                </Show>
              </Surface>
              {props.children}
            </>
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

/** The card's fields. They open in place of the card, and the learner starts in the first. */
function EditorPanel(props: {
  ref: (node: HTMLDivElement) => void;
  card: CardContent;
  disabled: boolean;
  onChange: (card: CardContent) => void;
}) {
  let root: HTMLDivElement | undefined;
  onSettled(() => {
    root?.querySelector<HTMLElement>('input, textarea')?.focus();
  });
  return (
    <div
      ref={(node) => {
        root = node;
        props.ref(node);
      }}
    >
      <CardEditor
        card={props.card}
        onChange={props.onChange}
        headingLevel={3}
        disabled={props.disabled}
      />
    </div>
  );
}

/**
 * The AI's proposal to split a question that asks several things (screens.md §6). Split
 * replaces the item with one Inbox question per part; approving learns it as one.
 */
export function SplitOffer(props: {
  parts: readonly string[];
  splitting: boolean;
  /** Another write, an AI change or the capture edit is running. */
  disabled: boolean;
  /** Why Split waits, such as for a connection. */
  hint: string | undefined;
  online: boolean;
  onSplit: () => void;
}) {
  const titleId = createUniqueId();
  return (
    <section class={styles.split} aria-labelledby={titleId}>
      <p id={titleId} class={styles.splitTitle}>
        This asks several things. Learn them as separate questions?
      </p>
      <ol class={styles.parts}>
        <For each={props.parts}>{(part) => <li class={styles.part}>{part}</li>}</For>
      </ol>
      <div class={styles.retry}>
        <Button
          size="small"
          variant="secondary"
          icon="split"
          busy={props.splitting}
          disabled={!props.online || (props.disabled && !props.splitting)}
          onClick={() => props.onSplit()}
        >
          Split
        </Button>
        <Show when={props.hint}>{(hint) => <span class={styles.hint}>{hint()}</span>}</Show>
      </div>
    </section>
  );
}

/** Bars in the shape of a card: title, pronunciation, meaning, examples. */
export function CardSkeleton() {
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
