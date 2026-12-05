import { createUniqueId, Show } from 'solid-js';
import { IconButton } from './IconButton';
import styles from './Stepper.module.css';

export interface StepperProps {
  label: string;
  description?: string | undefined;
  value: number;
  min: number;
  max: number;
  /** The change per press, such as 0.01. Values stay on this grid. */
  step: number;
  /** How a value reads, for example "85%". Screen readers hear the same text. */
  format: (value: number) => string;
  onChange: (value: number) => void;
  disabled?: boolean | undefined;
}

/** Decimal places in a step: 0.01 has 2. Rounding to them keeps 0.1 + 0.2 from reading 0.30000000000000004. */
function decimals(step: number): number {
  return String(step).split('.')[1]?.length ?? 0;
}

/**
 * A number within a small range, changed one step at a time: memory targets, speech speed.
 * The value is a spin button (Up and Down arrows step, Home and End jump to the ends). The
 * minus and plus buttons are for the pointer, so they stay out of the Tab order.
 */
export function Stepper(props: StepperProps) {
  const id = createUniqueId();
  const labelId = `${id}-label`;
  const descriptionId = `${id}-description`;
  let spin: HTMLDivElement | undefined;

  const clamp = (value: number) => Math.min(props.max, Math.max(props.min, value));
  const stepped = (steps: number) => {
    const onGrid = Math.round(props.value / props.step) + steps;
    return clamp(Number((onGrid * props.step).toFixed(decimals(props.step))));
  };
  const change = (next: number) => {
    if (!props.disabled && next !== props.value) props.onChange(next);
  };
  const press = (steps: number) => {
    change(stepped(steps));
    // Focus stays on the value, so the new value is announced and a button that turns
    // disabled at the end of the range never holds the focus.
    spin?.focus();
  };
  const onKeyDown = (event: KeyboardEvent) => {
    const next = {
      ArrowUp: () => stepped(1),
      ArrowDown: () => stepped(-1),
      Home: () => props.min,
      End: () => props.max,
    }[event.key];
    if (!next) return;
    event.preventDefault();
    change(next());
  };

  return (
    <div class={styles.root}>
      <div class={styles.text}>
        <span id={labelId} class={styles.label}>
          {props.label}
        </span>
        <Show when={props.description}>
          <span id={descriptionId} class={styles.description}>
            {props.description}
          </span>
        </Show>
      </div>
      <div class={styles.control}>
        <IconButton
          icon="minus"
          label={`Decrease ${props.label}`}
          size="compact"
          tabindex={-1}
          disabled={props.disabled || props.value <= props.min}
          onClick={() => press(-1)}
        />
        <div
          ref={spin}
          role="spinbutton"
          tabindex={props.disabled ? -1 : 0}
          class={styles.value}
          aria-labelledby={labelId}
          aria-describedby={props.description ? descriptionId : undefined}
          aria-valuenow={props.value}
          aria-valuemin={props.min}
          aria-valuemax={props.max}
          aria-valuetext={props.format(props.value)}
          aria-disabled={props.disabled ? 'true' : undefined}
          onKeyDown={onKeyDown}
        >
          {props.format(props.value)}
        </div>
        <IconButton
          icon="plus"
          label={`Increase ${props.label}`}
          size="compact"
          tabindex={-1}
          disabled={props.disabled || props.value >= props.max}
          onClick={() => press(1)}
        />
      </div>
    </div>
  );
}
