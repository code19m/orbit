import { Show } from 'solid-js';
import styles from './Logo.module.css';

/** An orbit drawn as a letter O, heavier on the far side and open where its moon passes. */
const ORBIT =
  'M312.5 106.3A160 160 0 1 0 405.7 199.5A66 66 0 0 1 370.6 215.4A104 104 0 1 1 296.6 141.4A66 66 0 0 1 312.5 106.3Z';

export interface LogoProps {
  /** Draw the mark on its navy tile, as the app icon does. Without it, for the navy shell. */
  tile?: boolean | undefined;
  class?: string | undefined;
}

/**
 * Orbit's mark: an item on its orbit, on its way back. Decorative; the app name always appears
 * next to it. Its shapes are drawn in the 512-unit grid of public/favicon.svg, which must stay
 * the same; without the tile the view is cut to the mark.
 */
export function Logo(props: LogoProps) {
  return (
    <svg
      class={[styles.logo, props.class]}
      viewBox={props.tile ? '0 0 512 512' : '96 96 320 320'}
      aria-hidden="true"
    >
      <Show when={props.tile}>
        <rect class={styles.tile} width="512" height="512" rx="112" />
      </Show>
      <path class={styles.orbit} d={ORBIT} />
      <circle class={styles.moon} cx="362" cy="150" r="42" />
    </svg>
  );
}
