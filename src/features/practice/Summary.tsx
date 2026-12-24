import { createUniqueId, For, onSettled, Show } from 'solid-js';
import { BottomBar, ButtonLink, Stat, Stats, Surface } from '~/ui';
import styles from './Summary.module.css';
import type { Outcome } from './session';

export interface SummaryProps {
  outcome: Outcome;
  /** How long the session took. */
  elapsedMs: number;
}

/** Whole minutes, or "<1" for a shorter session. */
function minutes(ms: number): string {
  const whole = Math.round(ms / 60_000);
  return whole < 1 ? '<1' : String(whole);
}

/**
 * The end of a session (screens.md §7): the numbers, the time, and the cards graded Forgot. No
 * praise and no score colours: the numbers are information, not a verdict. A session stopped
 * before its first grade shows zeros.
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
      <Surface as="section" padding="none" class={styles.card}>
        <div class={styles.head}>
          <h2 ref={heading} class={styles.title} tabindex={-1}>
            Session done
          </h2>
          <Stats>
            <Stat
              label={props.outcome.cards === 1 ? 'Card' : 'Cards'}
              value={props.outcome.cards}
            />
            <Stat label="Remembered" value={props.outcome.remembered} />
            <Stat label="Time" value={minutes(props.elapsedMs)} unit="min" />
          </Stats>
        </div>
        <Show when={props.outcome.forgot.length > 0}>
          <section class={styles.forgot} aria-labelledby={listId}>
            <h3 id={listId} class={styles.label}>
              Forgot
            </h3>
            <ul class={styles.list}>
              <For each={props.outcome.forgot}>
                {(title) => <li class={styles.item}>{title}</li>}
              </For>
            </ul>
          </section>
        </Show>
      </Surface>
      {/* Where the card's actions were: toasts show above it. */}
      <BottomBar class={styles.actions}>
        {/* Done goes back to Today. */}
        <ButtonLink href="/">Done</ButtonLink>
      </BottomBar>
    </div>
  );
}
