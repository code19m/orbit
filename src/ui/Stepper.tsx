import { I18nProvider } from '@kobalte/core/i18n';
import { NumberField } from '@kobalte/core/number-field';
import { createMemo, createSignal, Show } from 'solid-js';
import { Icon } from './Icon';
import buttonStyles from './IconButton.module.css';
import styles from './Stepper.module.css';

export interface StepperProps {
  label: string;
  description?: string | undefined;
  value: number;
  min: number;
  max: number;
  /** The change per press, such as 0.01. Values stay on this grid. */
  step: number;
  /** How the value reads, such as `{ style: 'percent' }` for "85%". Screen readers hear the same. */
  formatOptions?: Intl.NumberFormatOptions | undefined;
  onChange: (value: number) => void;
  disabled?: boolean | undefined;
}

/** Numbers read as the app's English copy writes them ("85%"), whatever the device's language. */
const LOCALE = 'en-US';

/** Decimal places in a step: 0.01 has 2. Rounding to them keeps 0.1 + 0.2 from reading 0.30000000000000004. */
function decimals(step: number): number {
  return String(step).split('.')[1]?.length ?? 0;
}

/**
 * A number within a small range, changed one step at a time: memory targets, speech speed.
 * Kobalte's NumberField gives the spin button: Up and Down arrows step, Page Up and Page Down
 * take ten steps, Home and End jump to the ends, and a typed value is kept within the range
 * when the field is left. The minus and plus buttons are for the pointer, so they stay out of
 * the Tab order and return focus to the value.
 */
export function Stepper(props: StepperProps) {
  const formatter = createMemo(() => new Intl.NumberFormat(LOCALE, props.formatOptions));
  // The field's text: the value, or what the learner is typing. It follows the value when that
  // changes from outside (a failed save shows the stored value again). Kobalte's own
  // uncontrolled text misses such a change: it formats the old text before Solid applies the
  // new one.
  const [text, setText] = createSignal(() => formatter().format(props.value));

  // Kobalte reports the start value, and each keystroke of a typed value ("9" on the way to
  // "90%"). Only a whole value within the range is a change.
  const onRawValueChange = (raw: number) => {
    if (props.disabled || Number.isNaN(raw) || raw < props.min || raw > props.max) return;
    const next = Number(raw.toFixed(decimals(props.step)));
    if (next !== props.value) props.onChange(next);
  };

  return (
    <I18nProvider locale={LOCALE}>
      <NumberField
        class={styles.root}
        value={text()}
        onChange={(value) => setText(String(value))}
        onRawValueChange={onRawValueChange}
        minValue={props.min}
        maxValue={props.max}
        step={props.step}
        formatOptions={props.formatOptions ?? {}}
        textValue={formatter().format(props.value)}
        // Scrolling the page past a focused field must not change a setting.
        changeOnWheel={false}
        disabled={props.disabled ?? false}
      >
        <div class={styles.text}>
          <NumberField.Label class={styles.label}>{props.label}</NumberField.Label>
          <Show when={props.description}>
            <NumberField.Description class={styles.description}>
              {props.description}
            </NumberField.Description>
          </Show>
        </div>
        <div class={styles.control}>
          <NumberField.DecrementTrigger
            aria-label={`Decrease ${props.label}`}
            title={`Decrease ${props.label}`}
            class={[buttonStyles.button, buttonStyles.ghost, buttonStyles.compact]}
          >
            <Icon name="minus" />
          </NumberField.DecrementTrigger>
          <NumberField.Input class={styles.value} />
          <NumberField.IncrementTrigger
            aria-label={`Increase ${props.label}`}
            title={`Increase ${props.label}`}
            class={[buttonStyles.button, buttonStyles.ghost, buttonStyles.compact]}
          >
            <Icon name="plus" />
          </NumberField.IncrementTrigger>
        </div>
      </NumberField>
    </I18nProvider>
  );
}
