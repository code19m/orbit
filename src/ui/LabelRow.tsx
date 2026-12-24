import type { JSX } from '@solidjs/web';
import styles from './LabelRow.module.css';

export interface LabelRowProps {
  /**
   * Help beside the label: a `Hint`. The caller brings it, so a control without one does not
   * load the code that places its bubble (docs/architecture.md §9, the sign-in gate's budget).
   */
  hint?: JSX.Element | undefined;
  /** Leave the label to screen readers. */
  hidden?: boolean | undefined;
  class?: string | undefined;
  /** The label element. */
  children: JSX.Element;
}

/** A field's label and its info button, side by side: a label element must not hold a button. */
export function LabelRow(props: LabelRowProps) {
  return (
    <div class={[styles.row, props.hidden && 'visually-hidden', props.class]}>
      {props.children}
      {props.hint}
    </div>
  );
}
