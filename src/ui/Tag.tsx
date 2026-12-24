import type { JSX } from '@solidjs/web';
import { Show } from 'solid-js';
import { Icon, type IconName } from './Icon';
import styles from './Tag.module.css';

export interface TagProps {
  /** accent: the one state on a row that the learner can act on. quiet: everything else. */
  tone?: 'quiet' | 'accent' | undefined;
  icon?: IconName | undefined;
  class?: string | undefined;
  children: JSX.Element;
}

/** A short state or property, such as "Ready" or "Master". Never a control: that is a Chip. */
export function Tag(props: TagProps) {
  return (
    <span class={[styles.tag, props.tone === 'accent' && styles.accent, props.class]}>
      <Show when={props.icon}>{(name) => <Icon name={name()} size="small" />}</Show>
      <span class={styles.text}>{props.children}</span>
    </span>
  );
}
