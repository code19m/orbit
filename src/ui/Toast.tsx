import { Toast, toaster, useToastContext } from '@kobalte/core/toast';
import { Portal } from '@solidjs/web';
import { onCleanup, onSettled, Show } from 'solid-js';
import { bottomBarPlace, watchToasts } from './BottomBar';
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
      // Kobalte makes each toast a `li` with the status role, in an `ol`. A list may hold only
      // list items, so the list and its toasts are plain elements; each toast stays a status.
      <Toast
        as="div"
        toastId={props.toastId}
        class={styles.toast}
        // The region ignores the pointer (see ToastRegion); the toast itself takes it.
        style={{ 'pointer-events': 'auto' }}
        priority="low"
        duration={options.duration ?? (options.action ? ACTION_DURATION : DEFAULT_DURATION)}
      >
        <Toast.Title class={styles.message}>{options.message}</Toast.Title>
        <Show when={options.action}>
          {(action) => <ToastAction label={action().label} onAction={action().onAction} />}
        </Show>
      </Toast>
    ),
    { region: 'app' },
  );
}

/**
 * A toast's one action. It closes its toast as the timer does, through the toast itself:
 * `toaster.dismiss` would replace the toast's entry in Kobalte's store with a copy, which
 * Solid's dev build reports (IMMUTABLE_UPDATE_IN_STORE).
 */
function ToastAction(props: { label: string; onAction: () => void }) {
  const toast = useToastContext();
  return (
    <button
      type="button"
      class={styles.action}
      onClick={() => {
        props.onAction();
        toast.close();
      }}
    >
      {props.label}
    </button>
  );
}

/**
 * Closes a toast from outside it. Kobalte then copies the toast's store entry, which Solid's dev
 * build reports (IMMUTABLE_UPDATE_IN_STORE); a toast's own action closes it without that.
 */
export function dismissToast(id: number): void {
  toaster.dismiss(id);
}

/** Removes every toast, shown or waiting, for example when the account signs out. */
export function clearToasts(): void {
  toaster.clear();
}

/**
 * Mount once in the app root. Toasts appear above the tab bar on phones, and above a screen's
 * bottom bar (BottomBar) when it has one, so they never cover its controls.
 */
export function ToastRegion() {
  // Kobalte keeps toasts in one store for the page. They belong to this region: when it goes,
  // so do they, so a later region never shows an old toast or its Undo.
  onCleanup(() => toaster.clear());
  const inset = () => bottomBarPlace().inset;
  // Set by the ref before the component settles.
  let region!: HTMLDivElement;
  // A bar above the toasts' usual place leaves them there (BottomBar).
  onSettled(() => watchToasts(region));
  return (
    <Portal>
      {/* Kobalte sets an inline pointer-events: auto on the region while toasts show; the
          region spans the screen width, so this keeps clicks beside a toast working.
          Kobalte's default name, "Notifications (alt+T)", offers a shortcut that Kobalte 2.0.0
          never sets up: ToastList adds its key listener only if its element is already set,
          and it is not yet. Working, it would take focus from a field as the learner types
          (screens.md §1); Toast.test.tsx checks that it does not.
          Alt+T stays off only because of that quirk, so a Kobalte update may turn it on; the
          test will tell. Do not turn it off with hotkey={[]}: Kobalte checks the keys with
          `every`, so an empty list matches every key, and any key would move focus to the
          toasts. */}
      <Toast.Region
        ref={region}
        regionId="app"
        aria-label="Notifications"
        class={styles.region}
        style={{
          'pointer-events': 'none',
          '--bottom-bar-inset': inset() === undefined ? undefined : `${inset()}px`,
        }}
        data-glide={bottomBarPlace().glide ? '' : undefined}
        limit={2}
        swipeDirection="down"
      >
        <Toast.List as="div" class={styles.list} />
      </Toast.Region>
    </Portal>
  );
}
