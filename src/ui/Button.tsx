import type { JSX } from '@solidjs/web';
import { omit, Show } from 'solid-js';
import styles from './Button.module.css';
import { Icon, type IconName } from './Icon';
import { Kbd } from './Kbd';

export type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger' | 'shell';
export type ButtonSize = 'large' | 'medium' | 'small';

interface CommonProps {
  variant?: ButtonVariant | undefined;
  size?: ButtonSize | undefined;
  /** Stretch to the container width. */
  block?: boolean | undefined;
  icon?: IconName | undefined;
  /** The key that does the same, such as "Space"; shown after the label with a keyboard. */
  shortcut?: string | undefined;
  /**
   * Shows a busy state and ignores presses. The button stays focusable (aria-disabled, not
   * disabled), so keyboard focus is not lost while work runs.
   */
  busy?: boolean | undefined;
  class?: string | undefined;
  children: JSX.Element;
}

export type ButtonProps = CommonProps &
  Omit<JSX.ButtonHTMLAttributes<HTMLButtonElement>, keyof CommonProps | 'onClick'> & {
    onClick?: JSX.EventHandler<HTMLButtonElement, MouseEvent> | undefined;
  };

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

function Content(props: {
  icon: IconName | undefined;
  size: ButtonSize | undefined;
  shortcut: string | undefined;
  children: JSX.Element;
}) {
  return (
    <>
      <Show when={props.icon}>
        {(name) => <Icon name={name()} size={props.size === 'small' ? 'small' : 'default'} />}
      </Show>
      <span class={styles.label}>{props.children}</span>
      <Show when={props.shortcut}>{(key) => <Kbd class={styles.key}>{key()}</Kbd>}</Show>
    </>
  );
}

/** The one button. Primary is navy and 52 px tall; use one primary per screen. */
export function Button(props: ButtonProps) {
  const rest = omit(
    props,
    'variant',
    'size',
    'block',
    'icon',
    'shortcut',
    'busy',
    'class',
    'children',
    'type',
    'onClick',
  );
  return (
    <button
      {...rest}
      type={props.type ?? 'button'}
      class={classes(props)}
      aria-busy={props.busy ? 'true' : undefined}
      aria-disabled={props.busy ? 'true' : undefined}
      onClick={(event) => {
        if (props.busy) {
          // Also stops a busy submit button from submitting its form again.
          event.preventDefault();
          return;
        }
        props.onClick?.(event);
      }}
    >
      <Content icon={props.icon} size={props.size} shortcut={props.shortcut}>
        {props.children}
      </Content>
    </button>
  );
}

/** A link styled as a button, for navigation actions such as "Back to Home". */
export function ButtonLink(props: ButtonLinkProps) {
  const rest = omit(
    props,
    'variant',
    'size',
    'block',
    'icon',
    'shortcut',
    'busy',
    'class',
    'children',
  );
  return (
    <a {...rest} class={classes(props)}>
      <Content icon={props.icon} size={props.size} shortcut={props.shortcut}>
        {props.children}
      </Content>
    </a>
  );
}
