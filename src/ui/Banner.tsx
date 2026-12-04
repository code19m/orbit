import type { JSX } from '@solidjs/web';
import { Show } from 'solid-js';
import styles from './Banner.module.css';
import { Icon, type IconName } from './Icon';

export interface BannerProps {
  icon?: IconName | undefined;
  children: JSX.Element;
  /** An optional action on the right, such as "Reload". */
  action?: JSX.Element | undefined;
}

/**
 * A quiet, full-width notice under the header: "No connection", "A new version is ready".
 * It is a polite status region; it never steals focus.
 */
export function Banner(props: BannerProps) {
  return (
    <div class={styles.banner} role="status">
      <Show when={props.icon}>{(name) => <Icon name={name()} size="small" />}</Show>
      <span class={styles.text}>{props.children}</span>
      <Show when={props.action}>{props.action}</Show>
    </div>
  );
}

export interface EmptyStateProps {
  title: string;
  children?: JSX.Element | undefined;
  action?: JSX.Element | undefined;
}

/** What a screen shows when there is nothing yet, with one way forward. */
export function EmptyState(props: EmptyStateProps) {
  return (
    <div class={styles.empty}>
      <p class={styles.emptyTitle}>{props.title}</p>
      <Show when={props.children}>
        <p class={styles.emptyText}>{props.children}</p>
      </Show>
      <Show when={props.action}>
        <div class={styles.emptyAction}>{props.action}</div>
      </Show>
    </div>
  );
}
