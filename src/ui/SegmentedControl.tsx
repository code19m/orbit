import { SegmentedControl as Kobalte } from '@kobalte/core/segmented-control';
import { For, Show } from 'solid-js';
import styles from './SegmentedControl.module.css';

export interface SegmentOption<T extends string> {
  value: T;
  label: string;
}

export interface SegmentedControlProps<T extends string> {
  label: string;
  /** Hide the label visually; it stays the group's accessible name. */
  hideLabel?: boolean | undefined;
  description?: string | undefined;
  options: readonly SegmentOption<T>[];
  value: T;
  onChange: (value: T) => void;
  disabled?: boolean | undefined;
}

/** One choice from two to four short options, with a sliding indicator. */
export function SegmentedControl<T extends string>(props: SegmentedControlProps<T>) {
  return (
    <Kobalte
      class={styles.root}
      value={props.value}
      onChange={(value) => props.onChange(value as T)}
      disabled={props.disabled ?? false}
    >
      <Kobalte.Label class={[styles.label, props.hideLabel && 'visually-hidden']}>
        {props.label}
      </Kobalte.Label>
      <div class={styles.track} role="presentation">
        <Kobalte.Indicator class={styles.indicator} />
        <For each={props.options}>
          {(option) => (
            <Kobalte.Item value={option.value} class={styles.item}>
              <Kobalte.ItemInput class={styles.input} />
              <Kobalte.ItemLabel class={styles.itemLabel}>{option.label}</Kobalte.ItemLabel>
            </Kobalte.Item>
          )}
        </For>
      </div>
      <Show when={props.description}>
        <Kobalte.Description class={styles.description}>{props.description}</Kobalte.Description>
      </Show>
    </Kobalte>
  );
}
