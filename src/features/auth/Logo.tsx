import styles from './Logo.module.css';

/**
 * Orbit's mark: a planet with one moon on a tilted orbit, as in the app icon. Decorative;
 * the app name always appears next to it. Its shapes, the orbit's stroke included, are drawn in
 * the 512-unit grid of public/favicon.svg and scale with the mark; only the colours are tokens.
 */
export function Logo(props: { class?: string | undefined }) {
  return (
    <svg class={[styles.logo, props.class]} viewBox="0 0 512 512" aria-hidden="true">
      <rect class={styles.tile} width="512" height="512" rx="112" />
      <ellipse
        class={styles.orbit}
        cx="256"
        cy="256"
        rx="176"
        ry="78"
        stroke-width="22"
        transform="rotate(-24 256 256)"
      />
      <circle class={styles.body} cx="256" cy="256" r="58" />
      <circle class={styles.tile} cx="403" cy="183" r="40" />
      <circle class={styles.body} cx="403" cy="183" r="27" />
    </svg>
  );
}
