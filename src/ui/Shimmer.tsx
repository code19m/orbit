import type { JSX } from '@solidjs/web';
import styles from './Shimmer.module.css';

export interface ShimmerTextProps {
  /** What is happening, in plain words: "Writing down what you said". */
  children: JSX.Element;
  /**
   * False leaves out the live region (default true): for a status repeated in a list, where
   * one live region for the whole list says it, as one per row would talk over each other.
   */
  live?: boolean | undefined;
  class?: string | undefined;
}

/**
 * AI-working state: the text itself shimmers. It is a polite live region, so screen readers
 * hear the status once. With reduced motion the text stays still and slightly dimmed.
 */
export function ShimmerText(props: ShimmerTextProps) {
  const live = () => props.live ?? true;
  return (
    <span
      class={[styles.shimmer, props.class]}
      role={live() ? 'status' : undefined}
      aria-live={live() ? 'polite' : undefined}
    >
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
