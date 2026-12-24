import { I18nProvider } from '@kobalte/core/i18n';
import { NumberField } from '@kobalte/core/number-field';
import type { JSX } from '@solidjs/web';
import { createMemo, createSignal, flush, Show } from 'solid-js';
import { Icon } from './Icon';
import buttonStyles from './IconButton.module.css';
import { LabelRow } from './LabelRow';
import styles from './Stepper.module.css';

/**
 * The ways a stepper reads its value: a plain number or a percent, with a number of decimal
 * places. A typed value is read back the same way (`parse`).
 */
export type StepperFormat = Pick<
  Intl.NumberFormatOptions,
  'minimumFractionDigits' | 'maximumFractionDigits'
> & { style?: 'decimal' | 'percent' };

export interface StepperProps {
  label: string;
  /** Help beside the label: a `Hint`. */
  hint?: JSX.Element | undefined;
  description?: string | undefined;
  value: number;
  min: number;
  max: number;
  /** The change per press, such as 0.01. Values stay on this grid. */
  step: number;
  /** How the value reads, such as `{ style: 'percent' }` for "85%". Screen readers hear the same. */
  formatOptions?: StepperFormat | undefined;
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
 * The number in the field's text, read as Kobalte reads it in English: "," groups digits and
 * "." starts the fraction. A percent is a share of one, typed with or without its sign: "90%"
 * and "90" are both 0.9. Not a number for an empty field, or one with only a sign or a point.
 */
function parse(text: string, format: StepperFormat): number {
  const plain = text.replace(/[\s,%]/g, '').replace('−', '-');
  if (!/^[-+]?(\d+\.?\d*|\.\d+)$/.test(plain)) return Number.NaN;
  const number = Number(plain);
  return format.style === 'percent' ? number / 100 : number;
}

/**
 * A number within a small range, changed one step at a time: memory targets, speech speed.
 * Kobalte's NumberField gives the spin button: Up and Down arrows step, Home and End jump to
 * the ends, and a typed value is kept within the range when the field is left. Page Up and
 * Page Down take ten steps. The minus and plus buttons are for the pointer, so they stay out
 * of the Tab order and return focus to the value.
 */
export function Stepper(props: StepperProps) {
  const formatter = createMemo(() => new Intl.NumberFormat(LOCALE, props.formatOptions));
  // The field's text: the value, or what the learner is typing. It follows the value when that
  // changes from outside (a failed save shows the stored value again). Kobalte's own
  // uncontrolled text misses such a change: it formats the old text before Solid applies the
  // new one.
  const [text, setText] = createSignal(() => formatter().format(props.value));

  const onGrid = (value: number) => Number(value.toFixed(decimals(props.step)));
  const change = (next: number) => {
    if (!props.disabled && next !== props.value) props.onChange(next);
  };

  // Kobalte reports each new text from the handler that made it: a step, or a keystroke of a
  // typed value ("9" on the way to "90%"). The value it reads as goes out in the same update, so
  // nothing shows the new text next to the old value. Only a whole value within the range is a
  // change. (Kobalte's own `onRawValueChange` comes from an effect, one update late.)
  const onTextChange = (value: string | number) => {
    const next = String(value);
    setText(next);
    const raw = parse(next, props.formatOptions ?? {});
    if (!Number.isNaN(raw) && raw >= props.min && raw <= props.max) change(onGrid(raw));
  };

  // Kobalte's Page Up and Page Down snap to tens of steps counted from the minimum and stop at
  // the last one below the maximum: 93% would go to 90%. Here they take ten steps from the
  // value, up to the ends. This listener runs first (capture phase) and keeps the key from
  // Kobalte.
  const onPageKey = (event: KeyboardEvent) => {
    const direction = { PageUp: 1, PageDown: -1 }[event.key];
    if (!direction || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    event.stopPropagation();
    const next = onGrid(props.value + direction * 10 * props.step);
    change(Math.min(props.max, Math.max(props.min, next)));
  };

  // Once the learner commits or leaves the field, it shows the stored value: a typed value
  // that was not stored (an empty field, or 125% where the step is 10%) must not stay. It runs
  // after Kobalte has committed the text, and the flush applies what that changed.
  const settle = () =>
    queueMicrotask(() => {
      flush();
      setText(formatter().format(props.value));
    });

  return (
    <I18nProvider locale={LOCALE}>
      <NumberField
        class={styles.root}
        value={text()}
        onChange={onTextChange}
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
          <LabelRow hint={props.hint}>
            <NumberField.Label class={styles.label}>{props.label}</NumberField.Label>
          </LabelRow>
          <Show when={props.description}>
            <NumberField.Description class={styles.description}>
              {props.description}
            </NumberField.Description>
          </Show>
        </div>
        <div
          class={styles.control}
          ref={(node) => node.addEventListener('keydown', onPageKey, true)}
        >
          <NumberField.DecrementTrigger
            aria-label={`Decrease ${props.label}`}
            title={`Decrease ${props.label}`}
            class={[buttonStyles.button, buttonStyles.ghost, buttonStyles.compact]}
          >
            <Icon name="minus" />
          </NumberField.DecrementTrigger>
          <NumberField.Input class={styles.value} onChange={settle} onBlur={settle} />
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
