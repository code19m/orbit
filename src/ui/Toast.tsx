import { Toast, toaster } from '@kobalte/core/toast';
import { Portal } from '@solidjs/web';
import { Show } from 'solid-js';
import styles from './Toast.module.css';

export interface ToastOptions {
  /** One short sentence: "Saved to Inbox." */
  message: string;
  /** An optional single action, usually Undo. The toast closes after it runs. */
  action?: { label: string; onAction: () => void } | undefined;
  /** Milliseconds before it hides; longer when there is an action to reach. */
  duration?: number | undefined;
}

const DEFAULT_DURATION = 4000;
const ACTION_DURATION = 6000;

/** Shows a toast and returns its id. Toasts announce politely and never take focus. */
export function showToast(options: ToastOptions): number {
  return toaster.show(
    (props) => (
      <Toast
        toastId={props.toastId}
        class={styles.toast}
        duration={options.duration ?? (options.action ? ACTION_DURATION : DEFAULT_DURATION)}
      >
        <Toast.Title class={styles.message}>{options.message}</Toast.Title>
        <Show when={options.action}>
          {(action) => (
            <button
              type="button"
              class={styles.action}
              onClick={() => {
                action().onAction();
                toaster.dismiss(props.toastId);
              }}
            >
              {action().label}
            </button>
          )}
        </Show>
      </Toast>
    ),
    { region: 'app' },
  );
}

export function dismissToast(id: number): void {
  toaster.dismiss(id);
}

/** Mount once in the app root. Toasts appear above the tab bar on phones. */
export function ToastRegion() {
  return (
    <Portal>
      <Toast.Region regionId="app" class={styles.region} limit={2} swipeDirection="down">
        <Toast.List class={styles.list} />
      </Toast.Region>
    </Portal>
  );
}
