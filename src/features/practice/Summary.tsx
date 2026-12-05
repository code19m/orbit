import { createUniqueId, For, onSettled, Show } from 'solid-js';
import { BottomBar, Button, ButtonLink, Surface } from '~/ui';
import styles from './Summary.module.css';
import type { Outcome } from './session';

export interface SummaryProps {
  outcome: Outcome;
  /** How long the session took. */
  elapsedMs: number;
  /** Cards are left to practise; Practise more starts the next session with them. */
  more: boolean;
  onMore: () => void;
}

/**
 * "14 cards. You remembered 11." None counts when the learner stopped before the first grade,
 * when every card was skipped (practised on another device, or unreadable), or when a grade was
 * not saved.
 */
function numbers(outcome: Outcome): string {
  if (outcome.cards === 0) return 'No cards were counted.';
  const cards = outcome.cards === 1 ? '1 card' : `${outcome.cards} cards`;
  return `${cards}. You remembered ${outcome.remembered}.`;
}

/** "It took 8 minutes." */
function duration(ms: number): string {
  const minutes = Math.round(ms / 60_000);
  if (minutes < 1) return 'It took less than a minute.';
  return minutes === 1 ? 'It took 1 minute.' : `It took ${minutes} minutes.`;
}

/**
 * The end of a session (screens.md §7): the numbers in plain words, the time, and the cards
 * graded Forgot. No praise and no score colours: the numbers are information, not a verdict.
 */
export function Summary(props: SummaryProps) {
  const listId = createUniqueId();
  let heading: HTMLHeadingElement | undefined;
  // The card's controls left with it; a screen reader starts from the summary.
  onSettled(() => {
    heading?.focus();
  });

  return (
    <div class={styles.summary}>
      <Surface as="section" class={styles.card}>
        <h2 ref={heading} class={styles.title} tabindex={-1}>
          Session done.
        </h2>
        <div class={styles.facts}>
          <p class={styles.numbers}>{numbers(props.outcome)}</p>
          <p class={styles.time}>{duration(props.elapsedMs)}</p>
        </div>
        <Show when={props.outcome.forgot.length > 0}>
          <section class={styles.forgot} aria-labelledby={listId}>
            <h3 id={listId} class={styles.label}>
              Forgot this time
            </h3>
            <ul class={styles.list}>
              <For each={props.outcome.forgot}>
                {(title) => <li class={styles.item}>{title}</li>}
              </For>
            </ul>
          </section>
        </Show>
      </Surface>
      {/* At the bottom of the screen, where the card's actions were: toasts show above it. */}
      <BottomBar class={styles.actions}>
        <Show when={props.more}>
          <Button onClick={() => props.onMore()}>Practise more</Button>
        </Show>
        {/* Done goes back to Today. */}
        <ButtonLink href="/" variant={props.more ? 'secondary' : 'primary'}>
          Done
        </ButtonLink>
      </BottomBar>
    </div>
  );
}
