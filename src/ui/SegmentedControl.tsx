import { RadioGroup } from '@kobalte/core/radio-group';
import { createSignal, For, Show } from 'solid-js';
import { LabelRow } from './LabelRow';
import styles from './SegmentedControl.module.css';

export interface SegmentOption<T extends string> {
  value: T;
  label: string;
}

export interface SegmentedControlProps<T extends string> {
  label: string;
  /** Hide the label visually; it stays the group's accessible name. */
  hideLabel?: boolean | undefined;
  /** Help behind an info button beside the label. */
  hint?: string | undefined;
  /** A line under the control: why it waits, for example. */
  description?: string | undefined;
  options: readonly SegmentOption<T>[];
  value: T;
  onChange: (value: T) => void;
  disabled?: boolean | undefined;
}

/**
 * One choice from two to four short options, with a sliding indicator. Kobalte's radio group
 * gives the behaviour and ARIA. The indicator is our own: segments share the width equally, so
 * the stylesheet places it from the chosen option's position alone. Nothing is measured, and a
 * resize moves it with the layout, at once.
 */
export function SegmentedControl<T extends string>(props: SegmentedControlProps<T>) {
  // The indicator slides only when the learner picks an option. When the page opens, or the
  // value changes from elsewhere, it is placed at once.
  const [moving, setMoving] = createSignal(false);
  // With reduced motion there is no slide, so no transition event would clear the mark.
  const slides = () => !window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  // A pick just as the last slide ends starts a new one in the same frame; reading the running
  // animations applies the pending style first, so that new slide is seen and keeps the mark.
  const settle = (event: TransitionEvent) => {
    const indicator = event.currentTarget as HTMLElement;
    if (!indicator.getAnimations?.().length) setMoving(false);
  };
  const selected = () => props.options.findIndex((option) => option.value === props.value);
  return (
    <RadioGroup
      class={styles.root}
      orientation="horizontal"
      data-moving={moving() ? '' : undefined}
      value={props.value}
      // Kobalte reads this once: a form reset goes back to the value the control opened with.
      // Without it, Kobalte would report an empty value. No form in the app is reset today.
      defaultValue={props.value}
      onChange={(value) => {
        // A pick from no chosen option draws the indicator in place: nothing slides.
        setMoving(slides() && selected() >= 0);
        props.onChange(value as T);
      }}
      disabled={props.disabled ?? false}
    >
      <LabelRow
        label={props.label}
        hint={props.hint}
        hidden={props.hideLabel}
        class={styles.labelRow}
      >
        <RadioGroup.Label class={styles.label}>{props.label}</RadioGroup.Label>
      </LabelRow>
      <div
        class={styles.track}
        role="presentation"
        style={{ '--segments': props.options.length, '--selected': selected() }}
      >
        <Show when={selected() >= 0}>
          <div
            class={styles.indicator}
            role="presentation"
            onTransitionEnd={settle}
            onTransitionCancel={settle}
          />
        </Show>
        <For each={props.options}>
          {(option) => (
            <RadioGroup.Item value={option.value} class={styles.item}>
              {/* A form reset gives each radio its default state: the chosen option stays checked. */}
              <RadioGroup.ItemInput
                class={styles.input}
                defaultChecked={option.value === props.value}
              />
              <RadioGroup.ItemLabel class={styles.itemLabel}>{option.label}</RadioGroup.ItemLabel>
            </RadioGroup.Item>
          )}
        </For>
      </div>
      <Show when={props.description}>
        <RadioGroup.Description class={styles.description}>
          {props.description}
        </RadioGroup.Description>
      </Show>
    </RadioGroup>
  );
}
