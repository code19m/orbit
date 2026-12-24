import type { JSX } from '@solidjs/web';
import { Show } from 'solid-js';
import styles from './Stats.module.css';

/** Numbers with short labels, side by side. */
export function Stats(props: { class?: string | undefined; children: JSX.Element }) {
  return <dl class={[styles.stats, props.class]}>{props.children}</dl>;
}

export interface StatProps {
  /** One or two words under the number, such as "Due". */
  label: string;
  value: string | number;
  /** A short unit after the number, such as "min". */
  unit?: string | undefined;
}

/** One number. A screen reader hears its label first: "Due, 7". */
export function Stat(props: StatProps) {
  return (
    <div class={styles.stat}>
      <dt class={styles.label}>{props.label}</dt>
      <dd class={styles.value}>
        {props.value}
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
