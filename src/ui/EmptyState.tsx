import { Dynamic, type JSX } from '@solidjs/web';
import { Show } from 'solid-js';
import styles from './EmptyState.module.css';
import type { IconName } from './Icon';
import { Tile } from './Tile';

export interface EmptyStateProps {
  /** What the screen is about, above the title. */
  icon?: IconName | undefined;
  title: string;
  /**
   * Make the title the page's heading, when the empty state is all the page shows and nothing
   * else names it. Otherwise the title is plain text under the page's own heading.
   */
  heading?: boolean | undefined;
  children?: JSX.Element | undefined;
  action?: JSX.Element | undefined;
}

/** What a screen shows when there is nothing yet, with one way forward. */
export function EmptyState(props: EmptyStateProps) {
  return (
    <div class={styles.empty}>
      <Show when={props.icon}>{(name) => <Tile icon={name()} class={styles.icon} />}</Show>
      <Dynamic component={props.heading ? 'h1' : 'p'} class={styles.title}>
        {props.title}
      </Dynamic>
      <Show when={props.children}>
        <p class={styles.text}>{props.children}</p>
      </Show>
      <Show when={props.action}>
        <div class={styles.action}>{props.action}</div>
      </Show>
    </div>
  );
}
