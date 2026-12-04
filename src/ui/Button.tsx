import type { JSX } from '@solidjs/web';
import { omit, Show } from 'solid-js';
import styles from './Button.module.css';
import { Icon, type IconName } from './Icon';

export type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger' | 'shell';
export type ButtonSize = 'large' | 'medium' | 'small';

interface CommonProps {
  variant?: ButtonVariant | undefined;
  size?: ButtonSize | undefined;
  /** Stretch to the container width. */
  block?: boolean | undefined;
  icon?: IconName | undefined;
  /** Shows a busy state and blocks presses, keeping the label for screen readers. */
  busy?: boolean | undefined;
  class?: string | undefined;
  children: JSX.Element;
}

export type ButtonProps = CommonProps &
  Omit<JSX.ButtonHTMLAttributes<HTMLButtonElement>, keyof CommonProps>;

export type ButtonLinkProps = CommonProps &
  Omit<JSX.AnchorHTMLAttributes<HTMLAnchorElement>, keyof CommonProps> & { href: string };

function classes(props: CommonProps) {
  return [
    styles.button,
    styles[props.variant ?? 'primary'],
    styles[props.size ?? 'large'],
    props.block && styles.block,
    props.busy && styles.busy,
    props.class,
  ];
}

function Content(props: { icon: IconName | undefined; children: JSX.Element }) {
  return (
    <>
      <Show when={props.icon}>{(name) => <Icon name={name()} />}</Show>
      <span class={styles.label}>{props.children}</span>
    </>
  );
}

/** The one button. Primary is navy and 52 px tall; use one primary per screen. */
export function Button(props: ButtonProps) {
  const rest = omit(props, 'variant', 'size', 'block', 'icon', 'busy', 'class', 'children', 'type');
  return (
    <button
      {...rest}
      type={props.type ?? 'button'}
      class={classes(props)}
      aria-busy={props.busy ? 'true' : undefined}
      disabled={props.disabled || props.busy}
    >
      <Content icon={props.icon}>{props.children}</Content>
    </button>
  );
}

/** A link styled as a button, for navigation actions such as "Back to Home". */
export function ButtonLink(props: ButtonLinkProps) {
  const rest = omit(props, 'variant', 'size', 'block', 'icon', 'busy', 'class', 'children');
  return (
    <a {...rest} class={classes(props)}>
      <Content icon={props.icon}>{props.children}</Content>
    </a>
  );
}
