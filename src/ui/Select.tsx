import type { JSX } from '@solidjs/web';
import { createUniqueId, For, Show } from 'solid-js';
import { Icon } from './Icon';
import { LabelRow } from './LabelRow';
import styles from './Select.module.css';

export interface SelectOption<T extends string> {
  value: T;
  label: string;
}

export interface SelectProps<T extends string> {
  label: string;
  /** Hide the label visually; it stays the field's accessible name. */
  hideLabel?: boolean | undefined;
  /** Help beside the label: a `Hint`. */
  hint?: JSX.Element | undefined;
  description?: string | undefined;
  options: readonly SelectOption<T>[];
  /** The chosen value; '' shows the placeholder. */
  value: T | '';
  /** The first line, shown while nothing is chosen ("Choose a language"). It cannot be chosen. */
  placeholder?: string | undefined;
  onChange: (value: T) => void;
  disabled?: boolean | undefined;
  ref?: ((element: HTMLSelectElement) => void) | undefined;
  class?: string | undefined;
}

/**
 * One choice from a long list, such as the device's voices. It is the browser's own select,
 * styled like a text field: its list is the device's picker, which on phones is a full-height
 * sheet that is easier to use than a popover, and it needs no extra code.
 */
export function Select<T extends string>(props: SelectProps<T>) {
  const id = createUniqueId();
  const descriptionId = `${id}-description`;
  return (
    <div class={[styles.root, props.class]}>
      <LabelRow hint={props.hint} hidden={props.hideLabel}>
        <label for={id} class={styles.label}>
          {props.label}
        </label>
      </LabelRow>
      <div class={styles.field}>
        {/* Each option says whether it is chosen. A value set once on the select is lost when
            the options are rebuilt, such as when the device's voices load, and the browser then
            shows the first option. Options are keyed by value, so a rebuilt list keeps them. */}
        <select
          id={id}
          ref={props.ref}
          class={styles.control}
          disabled={props.disabled ?? false}
          aria-describedby={props.description ? descriptionId : undefined}
          onChange={(event) => props.onChange(event.currentTarget.value as T)}
        >
          <Show when={props.placeholder}>
            {(placeholder) => (
              <option value="" disabled selected={props.value === ''}>
                {placeholder()}
              </option>
            )}
          </Show>
          <For each={props.options} keyed={(option) => option.value}>
            {(option) => (
              <option value={option().value} selected={option().value === props.value}>
                {option().label}
              </option>
            )}
          </For>
        </select>
        <Icon name="chevron-down" class={styles.chevron} />
      </div>
      <Show when={props.description}>
        <p id={descriptionId} class={styles.description}>
          {props.description}
        </p>
      </Show>
    </div>
  );
}
