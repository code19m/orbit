import type { JSX } from '@solidjs/web';
import {
  createEffect,
  createSignal,
  createUniqueId,
  For,
  flush,
  Match,
  onCleanup,
  onSettled,
  Show,
  Switch,
} from 'solid-js';
import type { CardContent } from '~/domain/edit';
import { ITEM_KINDS, type ItemKind } from '~/domain/model';
import {
  CardEditor,
  CardPanel,
  CardView,
  type FamilyMember,
  focusFirstIssue,
} from '~/features/card';
import { needsConnection } from '~/features/common';
import { type DraftView, KIND_LABELS } from '~/features/item-row';
import { Button, Icon, SegmentedControl, type SegmentOption, ShimmerText, Skeleton } from '~/ui';
import styles from './InboxItem.module.css';

/** Messages from screens.md §11. */
export const CHANGED = 'This item changed on another device. Check the new draft.';
const SAVED_ON_APPROVE = 'Your changes are saved when you approve.';
const OWN_SAVED_ON_APPROVE = 'Your card is saved when you approve.';
const PICK_KIND = 'Choose the kind of card to write.';
const AI_TOO = 'The AI has written a card too.';
const OWN_KEPT = "This is the AI's card. Your card is kept.";

/** The kinds to write a card as. The AI does not decide here: it could not write the card. */
const KIND_OPTIONS: readonly SegmentOption<ItemKind | ''>[] = ITEM_KINDS.map((kind) => ({
  value: kind,
  label: KIND_LABELS[kind],
}));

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
  /**
   * The learner writes the card themselves (Write it yourself), of this kind; null until they
   * pick one. `pick` when the item's kind was not known, so the learner chooses it. Undefined
   * while the card on screen is the AI's.
   */
  own: { kind: ItemKind | null; pick: boolean } | undefined;
  onWriteOwn: () => void;
  onOwnKind: (kind: ItemKind) => void;
  /** Drops the learner's card: the draft shows again. */
  onCancelOwn: () => void;
  /** Which card shows when the learner wrote one and the AI wrote one after it. */
  both: 'own' | 'ai' | undefined;
  /** Shows the other of the two cards. */
  onSwitch: () => void;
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
    () => [props.view, props.card, props.editing, props.own],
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
  // While the learner writes the card, the AI's state is not shown: their card is.
  const failed = () => {
    if (props.own) return undefined;
    return 'title' in props.view ? props.view : undefined;
  };
  let kindChoice: HTMLDivElement | undefined;
  // The kind of the learner's card on which Done showed every message. Until then a field of
  // theirs says what it needs only once they changed or left it: a new card is all empty, and
  // Approve's hint names the first thing to write. A kind they switch to starts quiet again.
  const [revealed, setRevealed] = createSignal<ItemKind | null>(null);
  const issues = (card: CardContent) => (props.own && revealed() !== card.kind ? 'touched' : 'all');

  // Write it yourself goes with the failed draft. The learner starts in the card's first field,
  // which the editor focuses when it opens, or at the kind, when it is not known yet.
  const writeOwn = () => {
    setRevealed(null);
    props.onWriteOwn();
    flush();
    if (focusLost()) kindChoice?.querySelector<HTMLElement>('input')?.focus();
  };

  // Done leaves the fields only once the card passes: else it shows every message and goes to
  // the first.
  const done = () => {
    if (!props.valid) {
      setRevealed(props.card?.kind ?? null);
      flush();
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
      <Show when={props.both}>
        {(shown) => (
          <div class={[styles.notice, styles.choice]}>
            <p>{shown() === 'own' ? AI_TOO : OWN_KEPT}</p>
            <Button
              size="small"
              variant="secondary"
              disabled={props.locked}
              onClick={() => props.onSwitch()}
            >
              {shown() === 'own' ? "Use the AI's card" : 'Use your card'}
            </Button>
          </div>
        )}
      </Show>
      <CardPanel
        title={
          <h2
            id={headingId}
            class={styles.title}
            tabindex={-1}
            ref={(node) => {
              heading = node;
            }}
          >
            Draft
          </h2>
        }
        kind={props.card?.kind}
        actions={
          <>
            {/* Back to the draft, also from the kind. Focus then goes to the heading. */}
            <Show when={props.own}>
              <Button
                variant="ghost"
                size="small"
                icon="x"
                disabled={props.locked}
                onClick={() => props.onCancelOwn()}
              >
                Cancel
              </Button>
            </Show>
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
          </>
        }
      >
        <Show when={props.card !== undefined && (props.editing || props.edited)}>
          <p class={styles.hint}>{props.own ? OWN_SAVED_ON_APPROVE : SAVED_ON_APPROVE}</p>
        </Show>
        {/* Only for an item of no known kind: a known one is changed with Change kind. */}
        <Show when={props.own?.pick ? props.own : undefined}>
          {(own) => (
            <div
              ref={(node) => {
                kindChoice = node;
              }}
            >
              <SegmentedControl
                label="Kind"
                options={KIND_OPTIONS}
                value={own().kind ?? ''}
                onChange={(kind) => {
                  if (kind !== '') props.onOwnKind(kind);
                }}
                description={own().kind === null ? PICK_KIND : undefined}
                disabled={props.locked}
              />
            </div>
          )}
        </Show>
        <Switch>
          <Match when={props.card}>
            {(card) => (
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
                  issues={issues(card())}
                  disabled={props.locked}
                  onChange={props.onChange}
                />
              </Show>
            )}
          </Match>
          <Match when={failed()}>
            {(failure) => (
              <div class={styles.failed}>
                {/* What happened, then what helps (draft-view.ts). */}
                <p class={styles.failedTitle}>{failure().title}</p>
                <p class={styles.reason}>{failure().reason}</p>
                <div class={styles.retry}>
                  <Show when={failure().state !== 'offline'}>
                    <Button
                      size="medium"
                      variant="secondary"
                      icon="refresh"
                      busy={props.retrying}
                      disabled={!props.online}
                      onClick={() => props.onRetry()}
                    >
                      Try again
                    </Button>
                  </Show>
                  {/* Writing needs no connection, and neither does Approve. */}
                  <Button
                    size="medium"
                    variant="secondary"
                    icon="pencil"
                    disabled={props.locked}
                    onClick={writeOwn}
                  >
                    Write it yourself
                  </Button>
                  <Show when={!props.online && failure().state !== 'offline'}>
                    <span class={styles.hint}>{needsConnection('Drafting')}</span>
                  </Show>
                </div>
              </div>
            )}
          </Match>
          <Match when={!props.own && props.view.state === 'writing'}>
            <div class={styles.writing} aria-busy="true">
              <ShimmerText>Writing the card</ShimmerText>
              <CardSkeleton />
            </div>
          </Match>
        </Switch>
      </CardPanel>
      <Show when={props.card !== undefined}>{props.children}</Show>
    </section>
  );
}

/** The card's fields. They open in place of the card, and the learner starts in the first. */
function EditorPanel(props: {
  ref: (node: HTMLDivElement) => void;
  card: CardContent;
  issues: 'all' | 'touched';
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
        issues={props.issues}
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
