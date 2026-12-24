import { Switch as Kobalte } from '@kobalte/core/switch';
import { Show } from 'solid-js';
import { LabelRow } from './LabelRow';
import styles from './Switch.module.css';

export interface SwitchProps {
  label: string;
  /** Help behind an info button beside the label. */
  hint?: string | undefined;
  description?: string | undefined;
  checked: boolean;
  onChange: (checked: boolean) => void;
  disabled?: boolean | undefined;
}

/** An on/off setting. The whole row is the hit area. */
export function Switch(props: SwitchProps) {
  return (
    <Kobalte
      class={styles.root}
      checked={props.checked}
      onChange={props.onChange}
      disabled={props.disabled ?? false}
    >
      <Kobalte.Input class={styles.input} />
      <div class={styles.text}>
        <LabelRow label={props.label} hint={props.hint} class={styles.labelRow}>
          <Kobalte.Label class={styles.label}>{props.label}</Kobalte.Label>
        </LabelRow>
        <Show when={props.description}>
          <Kobalte.Description class={styles.description}>{props.description}</Kobalte.Description>
        </Show>
      </div>
      <Kobalte.Control class={styles.control}>
        <Kobalte.Thumb class={styles.thumb} />
      </Kobalte.Control>
    </Kobalte>
  );
}
