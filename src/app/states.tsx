// Direct imports, not the ~/ui index: see App.tsx.
import { EmptyState } from '~/ui/Banner';
import { Button, ButtonLink } from '~/ui/Button';
import { Skeleton } from '~/ui/Shimmer';
import { Surface } from '~/ui/Surface';
import styles from './states.module.css';

/** Content that is on its way: bars in the shape of a screen, never a spinner (screens.md §1). */
export function PageSkeleton() {
  return (
    <div class={styles.skeleton} aria-busy="true">
      <span class="visually-hidden" role="status">
        Loading
      </span>
      <Surface class={styles.block}>
        <Skeleton width="45%" height="var(--text-title)" />
        <Skeleton width="70%" />
        <Skeleton height="var(--size-button)" class={styles.round} />
      </Surface>
      <Surface class={styles.block}>
        <Skeleton width="60%" />
        <Skeleton height="var(--size-control)" class={styles.round} />
      </Surface>
    </div>
  );
}

/** Reports an error that reached a boundary, for whoever reads the console. */
function useReport(error: unknown) {
  console.error('Orbit:', error);
}

/** Starting failed: the account or its access could not be read. */
export function StartFailed(props: { error: unknown; onRetry: () => void }) {
  useReport(props.error);
  return (
    <EmptyState
      title="Orbit could not start."
      action={
        <Button variant="secondary" icon="refresh" onClick={() => props.onRetry()}>
          Try again
        </Button>
      }
    >
      Check your connection and try again.
    </EmptyState>
  );
}

/** A screen failed while it was open. */
export function ScreenFailed(props: { error: unknown; onRetry: () => void }) {
  useReport(props.error);
  return (
    <EmptyState
      title="This screen could not be shown."
      action={
        <Button variant="secondary" icon="refresh" onClick={() => props.onRetry()}>
          Try again
        </Button>
      }
    >
      Check your connection and try again.
    </EmptyState>
  );
}

export function NotFound() {
  return (
    <EmptyState
      title="This page does not exist."
      action={
        <ButtonLink href="/" variant="secondary" icon="home">
          Go to Today
        </ButtonLink>
      }
    >
      The address may be old or mistyped.
    </EmptyState>
  );
}
