import type { JSX } from '@solidjs/web';
import styles from './Fields.module.css';

/**
 * A group of choices, one under the other with a hairline between them (Settings, an item's
 * level). Where the group is wide enough, each control stands at the end of its label's line;
 * the controls look at the group's width for that, not at the window's.
 */
export function Fields(props: { class?: string | undefined; children: JSX.Element }) {
  return <div class={[styles.fields, props.class]}>{props.children}</div>;
}
