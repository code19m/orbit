import { Show } from 'solid-js';
import styles from './Logo.module.css';

/** The planet, in two parts: its ring passes in front, with a gap on both sides. */
const PLANET =
  'M148.1 308.5A120 120 0 1 1 370.1 218.8A140 16 -22 0 1 148.1 308.5ZM364.8 306.7A120 120 0 0 1 213 368A228 94 -22 0 0 364.8 306.7Z';
/** The ring, open where it goes behind the planet. */
const RING =
  'M352 154.1A208 74 -22 1 1 116.2 249.3A140 140 0 0 0 120.6 291.4A160 36 -22 1 0 378 187.4A140 140 0 0 0 352 154.1Z';

export interface LogoProps {
  /** Draw the mark on its navy tile, as the app icon does. Without it, for the navy shell. */
  tile?: boolean | undefined;
  class?: string | undefined;
}

/**
 * Orbit's mark: a planet with its ring. Decorative; the app name always appears next to it. Its
 * shapes are drawn in the 512-unit grid of public/favicon.svg, which must stay the same; without
 * the tile the view is cut to the mark. The gaps are real, so it stands on any dark ground.
 */
export function Logo(props: LogoProps) {
  return (
    <svg
      class={[styles.logo, props.class]}
      viewBox={props.tile ? '0 0 512 512' : '56 56 400 400'}
      aria-hidden="true"
    >
      <Show when={props.tile}>
        <rect class={styles.tile} width="512" height="512" rx="112" />
      </Show>
      <path class={styles.planet} d={PLANET} />
      <path class={styles.ring} d={RING} />
    </svg>
  );
}
