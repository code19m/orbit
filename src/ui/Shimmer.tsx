import type { JSX } from '@solidjs/web';
import styles from './Shimmer.module.css';

export interface ShimmerTextProps {
  /** What is happening, in plain words: "Writing down what you said". */
  children: JSX.Element;
  class?: string | undefined;
}

/**
 * AI-working state: the text itself shimmers. It is a polite live region, so screen readers
 * hear the status once. With reduced motion the text stays still and slightly dimmed.
 */
export function ShimmerText(props: ShimmerTextProps) {
  return (
    <span class={[styles.shimmer, props.class]} role="status" aria-live="polite">
      {props.children}
    </span>
  );
}

/** A placeholder block for content that is loading. Decorative. */
export function Skeleton(props: {
  width?: string | undefined;
  height?: string | undefined;
  class?: string | undefined;
}) {
  return (
    <span
      class={[styles.skeleton, props.class]}
      style={{ width: props.width ?? '100%', height: props.height ?? '1em' }}
      aria-hidden="true"
    />
  );
}
