import type { JSX } from '@solidjs/web';
import styles from './Fields.module.css';
import { LabelRow } from './LabelRow';

/**
 * A group of choices, one under the other with a hairline between them (Settings, an item's
 * level). Where the group is wide enough, each control stands at the end of its label's line;
 * the controls look at the group's width for that, not at the window's.
 */
export function Fields(props: { children: JSX.Element }) {
  return <div class={styles.fields}>{props.children}</div>;
}

export interface FieldProps {
  label: string;
  /** Help beside the label: a `Hint`. */
  hint?: JSX.Element | undefined;
  /** A short value, a small button, or a value and the button that acts on it. */
  children: JSX.Element;
  /** What went wrong with it: a line that is as wide as the row. */
  message?: JSX.Element | undefined;
}

/** A row of `Fields` for what is not a form control: a value, or a button about the label. */
export function Field(props: FieldProps) {
  return (
    <div class={styles.field}>
      <LabelRow hint={props.hint}>
        <span class={styles.label}>{props.label}</span>
      </LabelRow>
      <div class={styles.end}>{props.children}</div>
      {props.message}
    </div>
  );
}
