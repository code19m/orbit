import { ButtonLink, Columns, EmptyState, Skeleton, Surface } from '~/ui';
import styles from './states.module.css';

/** Content that is on its way: bars in the shape of a screen, never a spinner (screens.md §1). */
export function PageSkeleton() {
  return (
    <div aria-busy="true">
      <span class="visually-hidden" role="status">
        Loading
      </span>
      <Columns
        aside={
          <Surface class={styles.block}>
            <Skeleton width="60%" />
            <Skeleton height="var(--size-control)" class={styles.round} />
          </Surface>
        }
      >
        <Surface class={styles.block}>
          <Skeleton width="45%" height="var(--text-title)" />
          <Skeleton width="70%" />
          <Skeleton height="var(--size-button)" class={styles.round} />
        </Surface>
      </Columns>
    </div>
  );
}

/** An address with no screen. Its title is the page's heading; the frame shows only "Orbit". */
export function NotFound() {
  return (
    <EmptyState
      icon="search"
      title="This page does not exist."
      heading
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
