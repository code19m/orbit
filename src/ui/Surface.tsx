import { Dynamic, type JSX } from '@solidjs/web';
import { Show } from 'solid-js';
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
