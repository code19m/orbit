import type { JSX } from '@solidjs/web';
import { Show } from 'solid-js';
import { Skeleton } from './Shimmer';
import styles from './Stats.module.css';

/** Numbers with short labels, side by side. */
export function Stats(props: { class?: string | undefined; children: JSX.Element }) {
  return <dl class={[styles.stats, props.class]}>{props.children}</dl>;
}

export interface StatProps {
  /** One or two words under the number, such as "Due". */
  label: string;
  /** Left out while the number loads: a placeholder of its height stands there. */
  value?: string | number | undefined;
  /** A short unit after the number, such as "min". */
  unit?: string | undefined;
}

/** One number. A screen reader hears its label first: "Due, 7". */
export function Stat(props: StatProps) {
  return (
    <div class={styles.stat}>
      <dt class={styles.label}>{props.label}</dt>
      <dd class={styles.value}>
        <Show when={props.value !== undefined} fallback={<Skeleton width="2ch" />}>
          {props.value}
        </Show>
        <Show when={props.unit}>
          {(unit) => (
            <>
              {' '}
              <span class={styles.unit}>{unit()}</span>
            </>
          )}
        </Show>
      </dd>
    </div>
  );
}
