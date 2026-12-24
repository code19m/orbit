import type { JSX } from '@solidjs/web';
import { Show } from 'solid-js';
import { Hint } from './Hint';
import styles from './LabelRow.module.css';

export interface LabelRowProps {
  /** The label's words, which also name the info button: "About Theme". */
  label: string;
  /** What the info button beside the label says. No hint, no button. */
  hint?: string | undefined;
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
      <Show when={props.hint}>
        {(text) => <Hint label={`About ${props.label}`} text={text()} />}
      </Show>
    </div>
  );
}
