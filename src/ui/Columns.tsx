import type { JSX } from '@solidjs/web';
import styles from './Columns.module.css';

export interface ColumnsProps {
  /** What goes with the main column: choices about it, actions on it. */
  aside: JSX.Element;
  class?: string | undefined;
  /** The main column. */
  children: JSX.Element;
}

/**
 * A screen's main column with a side column (DESIGN.md, Layout). From 64 rem they stand side by
 * side, and the side column stays in view while the main one scrolls. On narrower screens the
 * side column's parts come after the main one, as parts of one column: a bar among them can then
 * stick to the window's bottom edge along the whole page.
 */
export function Columns(props: ColumnsProps) {
  return (
    <div class={[styles.columns, props.class]}>
      <div class={styles.main}>{props.children}</div>
      <div class={styles.aside}>{props.aside}</div>
    </div>
  );
}
