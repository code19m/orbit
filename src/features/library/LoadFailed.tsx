import { createEffect } from 'solid-js';
import { Button, EmptyState } from '~/ui';

/** A Library list or item could not be read: say so, and offer to read it again. */
export function LoadFailed(props: { title: string; error: unknown; onRetry: () => void }) {
  createEffect(
    () => props.error,
    (error) => console.error('Orbit:', error),
  );
  return (
    <EmptyState
      icon="alert"
      title={props.title}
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
