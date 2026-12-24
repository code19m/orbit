import type { JSX } from '@solidjs/web';
import { omit, Show } from 'solid-js';
import styles from './Chip.module.css';
import { Icon, type IconName } from './Icon';

export type ChipProps = {
  /** When set, the chip is a toggle (aria-pressed). Leave undefined for an action chip. */
  pressed?: boolean | undefined;
  icon?: IconName | undefined;
  class?: string | undefined;
  children: JSX.Element;
} & Omit<JSX.ButtonHTMLAttributes<HTMLButtonElement>, 'children' | 'class'>;

/** A pill button for filters (toggle) and suggestions (action). */
export function Chip(props: ChipProps) {
  const rest = omit(props, 'pressed', 'icon', 'class', 'children', 'type');
  return (
    <button
      {...rest}
      type={props.type ?? 'button'}
      aria-pressed={props.pressed === undefined ? undefined : props.pressed ? 'true' : 'false'}
      class={[styles.chip, props.class]}
    >
      <Show when={props.icon}>{(name) => <Icon name={name()} size="small" />}</Show>
      <span class={styles.label}>{props.children}</span>
    </button>
  );
}

export interface ChipRowProps {
  /** Accessible name of the group, for example "Topic". */
  label: string;
  /** On phones, scroll sideways instead of wrapping (a row above other content). */
  scroll?: boolean | undefined;
  children: JSX.Element;
}

/** A labelled group of chips. */
export function ChipRow(props: ChipRowProps) {
  return (
    <fieldset class={[styles.row, props.scroll && styles.scroll]}>
      <legend class="visually-hidden">{props.label}</legend>
      {props.children}
    </fieldset>
  );
}
