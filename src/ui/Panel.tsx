import type { JSX } from '@solidjs/web';
import { createUniqueId } from 'solid-js';
import styles from './Panel.module.css';

export interface PanelProps {
  /** A noun that names the group: its heading and its accessible name. */
  title: string;
  /** Leave the title to screen readers, where the content already shows what it is. */
  hideTitle?: boolean | undefined;
  /** Next to the title: a count, a tag or an info button (Hint). */
  mark?: JSX.Element | undefined;
  /** At the end of the title's line: a small button or a link. */
  action?: JSX.Element | undefined;
  /** none: for a list of rows, which brings its own padding. */
  padding?: 'none' | 'default' | undefined;
  class?: string | undefined;
  children: JSX.Element;
}

/** A white card with a title: one group of a screen. */
export function Panel(props: PanelProps) {
  const id = createUniqueId();
  return (
    <section
      class={[styles.panel, props.padding === 'none' && styles.flush, props.class]}
      aria-labelledby={id}
    >
      <header class={[styles.header, props.hideTitle && 'visually-hidden']}>
        <h2 id={id} class={styles.title}>
          {props.title}
        </h2>
        {props.mark}
        <div class={styles.action}>{props.action}</div>
      </header>
      {props.children}
    </section>
  );
}
