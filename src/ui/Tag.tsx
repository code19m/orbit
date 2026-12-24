import type { JSX } from '@solidjs/web';
import { Show } from 'solid-js';
import { Icon, type IconName } from './Icon';
import styles from './Tag.module.css';

export interface TagProps {
  /** accent: the one state on a row that the learner can act on. quiet: everything else. */
  tone?: 'quiet' | 'accent' | undefined;
  icon?: IconName | undefined;
  children: JSX.Element;
}

/** A short state or property, such as "Ready" or "Master". Never a control: that is a Chip. */
export function Tag(props: TagProps) {
  return (
    <span class={[styles.tag, props.tone === 'accent' && styles.accent]}>
      <Show when={props.icon}>{(name) => <Icon name={name()} size="small" />}</Show>
      {props.children}
    </span>
  );
}
