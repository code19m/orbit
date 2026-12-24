import { TextField as Kobalte } from '@kobalte/core/text-field';
import type { JSX } from '@solidjs/web';
import { createUniqueId, Show } from 'solid-js';
import { LabelRow } from './LabelRow';
import styles from './TextField.module.css';

export interface TextFieldProps {
  label: string;
  hideLabel?: boolean | undefined;
  value: string;
  onChange: (value: string) => void;
  placeholder?: string | undefined;
  /** Help behind an info button beside the label. */
  hint?: string | undefined;
  description?: string | undefined;
  /** Shown below the field and announced; also marks the field invalid. */
  error?: string | undefined;
  /**
   * Announce the error when it shows (default true). Turn it off for checks run as the learner
   * types, which would talk over their typing: the field is still marked invalid and has the
   * error as its description, so a screen reader reads it with the field.
   */
  announceError?: boolean | undefined;
  multiline?: boolean | undefined;
  /** Rows for a multiline field before it grows. */
  rows?: number | undefined;
  maxLength?: number | undefined;
  disabled?: boolean | undefined;
  required?: boolean | undefined;
  autofocus?: boolean | undefined;
  inputMode?: JSX.HTMLAttributes<HTMLInputElement>['inputmode'] | undefined;
  autocomplete?: string | undefined;
  /**
   * False turns off the browser's spelling marks, for a field whose spelling is being tested
   * (a practice answer), where a mark would give the answer away.
   */
  spellcheck?: boolean | undefined;
  /**
   * "off" stops a phone keyboard from correcting words as they are typed (WebKit), for the
   * same fields. Separate from `spellcheck`.
   */
  autocorrect?: 'on' | 'off' | undefined;
  /** How a phone keyboard starts words: "none" keeps lower case, for an answer to compare. */
  autocapitalize?: 'off' | 'none' | 'on' | 'sentences' | 'words' | 'characters' | undefined;
  enterKeyHint?: JSX.HTMLAttributes<HTMLInputElement>['enterkeyhint'] | undefined;
  /** Content inside the field's trailing edge, such as a microphone button. */
  trailing?: JSX.Element | undefined;
  ref?: ((element: HTMLInputElement | HTMLTextAreaElement) => void) | undefined;
  onKeyDown?: ((event: KeyboardEvent) => void) | undefined;
  class?: string | undefined;
}

/** A labelled text input or text area with a description and an error message. */
export function TextField(props: TextFieldProps) {
  // The description and the error are plain elements that the field names itself. Kobalte's
  // own parts register with the field in an effect, one update after they appear, so a new
  // error would first show on a field that does not name it yet.
  const descriptionId = createUniqueId();
  const errorId = createUniqueId();
  const describedBy = () => {
    if (props.error) return errorId;
    return props.description ? descriptionId : undefined;
  };
  const shared = () => ({
    class: styles.control,
    placeholder: props.placeholder,
    maxLength: props.maxLength,
    autofocus: props.autofocus,
    autocomplete: props.autocomplete,
    // An enumerated attribute: `false` would remove it, which leaves spelling marks on.
    spellcheck: props.spellcheck === undefined ? undefined : props.spellcheck ? 'true' : 'false',
    autocorrect: props.autocorrect,
    autocapitalize: props.autocapitalize,
    inputmode: props.inputMode,
    enterkeyhint: props.enterKeyHint,
    onKeyDown: props.onKeyDown,
    'aria-describedby': describedBy(),
  });
  return (
    <Kobalte
      class={[styles.root, props.class]}
      value={props.value}
      onChange={props.onChange}
      validationState={props.error ? 'invalid' : 'valid'}
      disabled={props.disabled ?? false}
      required={props.required ?? false}
    >
      <LabelRow label={props.label} hint={props.hint} hidden={props.hideLabel}>
        <Kobalte.Label class={styles.label}>{props.label}</Kobalte.Label>
      </LabelRow>
      <div class={styles.field}>
        <Show when={props.multiline} fallback={<Kobalte.Input {...shared()} ref={props.ref} />}>
          <Kobalte.TextArea {...shared()} ref={props.ref} rows={props.rows ?? 3} autoResize />
        </Show>
        <Show when={props.trailing}>
          <div class={styles.trailing}>{props.trailing}</div>
        </Show>
      </div>
      <Show when={props.description && !props.error}>
        <div id={descriptionId} class={styles.description}>
          {props.description}
        </div>
      </Show>
      <Show when={props.error}>
        <div
          id={errorId}
          class={styles.error}
          role={props.announceError === false ? undefined : 'alert'}
        >
          {props.error}
        </div>
      </Show>
    </Kobalte>
  );
}
