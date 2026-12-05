import { SegmentedControl as Kobalte } from '@kobalte/core/segmented-control';
import { createSignal, For, Show } from 'solid-js';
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
  // The indicator slides only when the learner picks an option. Kobalte means to place it
  // without a transition at first and on resize, but under Solid 2 it reads its own flag before
  // the write lands, so the indicator would slide in from the corner when the page opens.
  const [moving, setMoving] = createSignal(false);
  // With reduced motion there is no slide, so no transition event would clear the mark.
  const slides = () => !window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  // A pick just as the last slide ends starts a new one in the same frame; reading the running
  // animations applies the pending style first, so that new slide is seen and keeps the mark.
  const settle = (event: TransitionEvent) => {
    const indicator = event.currentTarget as HTMLElement;
    if (!indicator.getAnimations?.().length) setMoving(false);
  };
  return (
    <Kobalte
      class={styles.root}
      data-moving={moving() ? '' : undefined}
      value={props.value}
      onChange={(value) => {
        setMoving(slides());
        props.onChange(value as T);
      }}
      disabled={props.disabled ?? false}
    >
      <Kobalte.Label class={[styles.label, props.hideLabel && 'visually-hidden']}>
        {props.label}
      </Kobalte.Label>
      <div class={styles.track} role="presentation">
        <Kobalte.Indicator
          class={styles.indicator}
          onTransitionEnd={settle}
          onTransitionCancel={settle}
        />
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
