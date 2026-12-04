import type { JSX } from '@solidjs/web';
import { omit } from 'solid-js';
import { Icon, type IconName } from './Icon';
import styles from './IconButton.module.css';

export type IconButtonVariant = 'ghost' | 'shell' | 'soft' | 'danger' | 'recording';

export type IconButtonProps = {
  icon: IconName;
  /** Required: the accessible name, also shown as a native tooltip. */
  label: string;
  variant?: IconButtonVariant | undefined;
  /** default: 44 px square; compact: 40 px, for dense rows (still a 44 px hit area). */
  size?: 'default' | 'compact' | undefined;
  round?: boolean | undefined;
  class?: string | undefined;
} & Omit<JSX.ButtonHTMLAttributes<HTMLButtonElement>, 'children' | 'class'>;

/** A square button that shows only an icon. */
export function IconButton(props: IconButtonProps) {
  const rest = omit(props, 'icon', 'label', 'variant', 'size', 'round', 'class', 'type');
  return (
    <button
      {...rest}
      type={props.type ?? 'button'}
      aria-label={props.label}
      title={props.label}
      class={[
        styles.button,
        styles[props.variant ?? 'ghost'],
        props.size === 'compact' && styles.compact,
        props.round && styles.round,
        props.class,
      ]}
    >
      <Icon name={props.icon} />
    </button>
  );
}
