import type { JSX } from '@solidjs/web';
import { Show } from 'solid-js';
import styles from './Banner.module.css';
import { Icon, type IconName } from './Icon';

export interface BannerProps {
  icon?: IconName | undefined;
  children: JSX.Element;
  /** A short value beside the text, such as a count. Screen readers do not announce its changes. */
  value?: string | undefined;
  /** An optional action on the right, such as "Reload". */
  action?: JSX.Element | undefined;
}

/**
 * A quiet notice above the content, as wide as it: "No connection", "A new version is ready".
 * Its text is a polite status region; it never steals focus.
 */
export function Banner(props: BannerProps) {
  return (
    <div class={styles.banner}>
      <Show when={props.icon}>{(name) => <Icon name={name()} size="small" />}</Show>
      <span class={styles.text} role="status">
        {props.children}
      </span>
      <Show when={props.value}>{(value) => <span class={styles.value}>{value()}</span>}</Show>
      <Show when={props.action}>{props.action}</Show>
    </div>
  );
}
