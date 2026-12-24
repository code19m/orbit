import type { JSX } from '@solidjs/web';
import { createEffect, createSignal, onSettled, Show } from 'solid-js';
import { useApp } from '~/features/context';
import { isCodeFailure, reloadApp } from '~/platform';
import { Button, EmptyState } from '~/ui';

/**
 * How long a screen may wait without a connection before it says so: what this device keeps
 * takes a moment to read, and shows without one.
 */
export const KEPT_MS = 500;

/** In place of what only the server has, while there is no connection (screens.md §1). */
export function NoConnection() {
  return (
    <div role="status">
      <EmptyState icon="wifi-off" title="This needs a connection.">
        It opens when you are back online.
      </EmptyState>
    </div>
  );
}

/**
 * The fallback of a `<Loading>` whose content comes from the server: its skeleton, given as
 * children, or what it waits for. Lists that follow the server never fail without a connection,
 * so a skeleton alone would stay without a word.
 */
export function Waiting(props: { children: JSX.Element }) {
  const app = useApp();
  const [late, setLate] = createSignal(false);
  onSettled(() => {
    const timer = setTimeout(() => setLate(true), KEPT_MS);
    return () => clearTimeout(timer);
  });
  return (
    <Show when={late() && !app.online()} fallback={props.children}>
      <NoConnection />
    </Show>
  );
}

/** Firestore's code for a server it did not reach. Firebase itself is not in the first route. */
const isUnreached = (error: unknown) =>
  typeof error === 'object' && error !== null && 'code' in error && error.code === 'unavailable';

export interface FailedProps {
  /** What could not be shown. */
  title: string;
  error: unknown;
  online: boolean;
  /** Loads it again. */
  onRetry: () => void;
}

/**
 * The fallback of an `<Errored>` (screens.md §1). Without a connection it waits like the rest,
 * and tries again by itself once the connection is back. With one, it offers what can help.
 */
export function Failed(props: FailedProps) {
  createEffect(
    () => props.error,
    (error) => console.error('Orbit:', error),
  );
  createEffect(
    () => props.online,
    (online, before) => {
      if (online && before === false) props.onRetry();
    },
  );
  return (
    <Show when={props.online} fallback={<NoConnection />}>
      <div role="status">
        <EmptyState
          icon="alert"
          title={props.title}
          action={
            <Show
              when={isCodeFailure(props.error)}
              fallback={
                <Button variant="secondary" icon="refresh" onClick={() => props.onRetry()}>
                  Try again
                </Button>
              }
            >
              <Button variant="secondary" icon="refresh" onClick={reloadApp}>
                Reload
              </Button>
            </Show>
          }
        >
          {isUnreached(props.error) ? 'Check your connection.' : undefined}
        </EmptyState>
      </div>
    </Show>
  );
}
