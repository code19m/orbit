import { Dynamic, type JSX } from '@solidjs/web';
import { omit, Show } from 'solid-js';
import { Icon, type IconName } from './Icon';
import styles from './Surface.module.css';

export interface SurfaceProps {
  /** none: for lists of rows that bring their own padding. */
  padding?: 'none' | 'default' | undefined;
  as?: 'div' | 'section' | 'article' | undefined;
  class?: string | undefined;
  children: JSX.Element;
}

/** A white card on the marble background. */
export function Surface(props: SurfaceProps) {
  return (
    <Dynamic
      component={props.as ?? 'div'}
      class={[styles.surface, props.padding === 'none' && styles.flush, props.class]}
    >
      {props.children}
    </Dynamic>
  );
}

type RowContentProps = {
  icon?: IconName | undefined;
  /** Secondary text on the right, such as "6 drafts ready". */
  detail?: JSX.Element | undefined;
  /** Show a chevron: the row leads somewhere. */
  chevron?: boolean | undefined;
  children: JSX.Element;
};

function RowContent(props: RowContentProps) {
  return (
    <>
      <Show when={props.icon}>{(name) => <Icon name={name()} class={styles.rowIcon} />}</Show>
      <span class={styles.rowLabel}>{props.children}</span>
      <Show when={props.detail}>
        <span class={styles.rowDetail}>{props.detail}</span>
      </Show>
      <Show when={props.chevron}>
        <Icon name="chevron-right" class={styles.rowChevron} />
      </Show>
    </>
  );
}

export type ListRowLinkProps = RowContentProps &
  Omit<JSX.AnchorHTMLAttributes<HTMLAnchorElement>, 'children'> & { href: string };

/** A full-width row that navigates. Rows stack inside a Surface with padding="none". */
export function ListRowLink(props: ListRowLinkProps) {
  const rest = omit(props, 'icon', 'detail', 'chevron', 'children', 'class');
  return (
    <a {...rest} class={[styles.row, props.class]}>
      <RowContent icon={props.icon} detail={props.detail} chevron={props.chevron ?? true}>
        {props.children}
      </RowContent>
    </a>
  );
}

export type ListRowButtonProps = RowContentProps &
  Omit<JSX.ButtonHTMLAttributes<HTMLButtonElement>, 'children'>;

/** A full-width row that acts in place. */
export function ListRowButton(props: ListRowButtonProps) {
  const rest = omit(props, 'icon', 'detail', 'chevron', 'children', 'class', 'type');
  return (
    <button {...rest} type={props.type ?? 'button'} class={[styles.row, props.class]}>
      <RowContent icon={props.icon} detail={props.detail} chevron={props.chevron ?? false}>
        {props.children}
      </RowContent>
    </button>
  );
}

/** A count bubble, for example unread drafts on the Inbox tab. */
export function Badge(props: { count: number; label: string; class?: string | undefined }) {
  return (
    <Show when={props.count > 0}>
      <span class={[styles.badge, props.class]} aria-hidden="true">
        {props.count > 99 ? '99+' : props.count}
      </span>
      <span class="visually-hidden">{props.label}</span>
    </Show>
  );
}
