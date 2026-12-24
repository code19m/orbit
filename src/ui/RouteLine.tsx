import { createMemo, For, Show } from 'solid-js';
import styles from './RouteLine.module.css';

export interface RouteLineProps {
  /** Number of stops (cards) on the route. */
  total: number;
  /** Stops already passed. With `current`, the next stop is drawn as the current one. */
  done: number;
  /** Highlight the stop after the passed ones (a session in progress). */
  current?: boolean | undefined;
  /** Accessible summary, for example "Card 8 of 11". */
  label: string;
}

/** Many stops make the dots small; above this the line stays readable without overlap. */
const SMALL_STOPS_AFTER = 16;
/** Above this, small dots would touch on a narrow phone: only the ends and the current stop show. */
const ALL_STOPS_UP_TO = 20;

/**
 * Orbit's signature: a metro route line. Each card is a stop; the line fills as you ride.
 * Decorative for screen readers, which get `label` instead.
 */
export function RouteLine(props: RouteLineProps) {
  const endsOnly = () => props.total > ALL_STOPS_UP_TO;
  const kindOf = (index: number) => {
    if (index < props.done) return 'passed';
    return props.current && index === props.done ? 'current' : 'ahead';
  };
  const stops = createMemo(() =>
    endsOnly()
      ? [kindOf(0), kindOf(props.total - 1)]
      : Array.from({ length: Math.max(0, props.total) }, (_, index) => kindOf(index)),
  );
  const progress = createMemo(() => {
    if (props.total <= 1) return props.done > 0 ? 1 : 0;
    return Math.min(1, Math.max(0, props.done / (props.total - 1)));
  });

  return (
    <div class={styles.root} role="img" aria-label={props.label}>
      <span class={styles.track} />
      <span class={styles.fill} style={{ '--progress': progress() }} />
      {/* Unkeyed: each position keeps its element, so a stop changes class and animates. */}
      <For each={stops()} keyed={false}>
        {(kind) => (
          <span
            class={[styles.stop, styles[kind()], props.total > SMALL_STOPS_AFTER && styles.small]}
          />
        )}
      </For>
      {/* The current stop between the ends, where the line's fill ends. */}
      <Show when={endsOnly() && props.current && props.done > 0 && props.done < props.total - 1}>
        <span
          class={[styles.stop, styles.current, styles.small, styles.between]}
          style={{ '--progress': progress() }}
        />
      </Show>
    </div>
  );
}
