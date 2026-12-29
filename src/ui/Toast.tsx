import { Toast, toaster, useToastContext } from '@kobalte/core/toast';
import { Portal } from '@solidjs/web';
import { onCleanup, onSettled, Show, untrack } from 'solid-js';
import { bottomBarPlace, watchToasts } from './BottomBar';
import styles from './Toast.module.css';

export interface ToastOptions {
  /** One short sentence: "Saved to Inbox." */
  message: string;
  /** An optional single action, usually Undo. The toast closes after it runs. */
  action?: { label: string; onAction: () => void } | undefined;
  /** Milliseconds before it hides; longer when there is an action to reach. */
  duration?: number | undefined;
  /**
   * For news from the background that only the toast tells, such as a save that failed later. It
   * waits while the page is hidden, and each return to the page gives it its whole time.
   */
  untilSeen?: boolean | undefined;
}

const DEFAULT_DURATION = 4000;
const ACTION_DURATION = 6000;
/** How much longer a toast stays, at least, for the pointer or the keyboard's focus on it. */
const HOLD_DURATION = 2000;
/** The most toasts on screen. A new one takes the place of the oldest, so toasts never queue. */
const LIMIT = 2;

/** The toasts that have not closed, oldest first, with each one's `close` once it is on screen. */
const open = new Map<number, (() => void) | undefined>();

/** Shows a toast and returns its id. Toasts announce politely and never take focus. */
export function showToast(options: ToastOptions): number {
  const duration = options.duration ?? (options.action ? ACTION_DURATION : DEFAULT_DURATION);
  const id = toaster.show(
    (props) => {
      let toast!: HTMLDivElement;
      return (
        // Kobalte makes each toast a `li` with the status role, in an `ol`. A list may hold only
        // list items, so the list and its toasts are plain elements; each toast stays a status.
        <Toast
          ref={toast}
          as="div"
          toastId={props.toastId}
          class={styles.toast}
          // The region ignores the pointer (see ToastRegion); the toast itself takes it.
          style={{ 'pointer-events': 'auto' }}
          priority="low"
          // Kobalte's timer is off: ToastTime closes the toast.
          persistent
          // Kobalte's toast can have the focus, but a click or a tap must not give it: the next
          // key, even Shift, would make it the keyboard's focus, which keeps a toast (ToastTime).
          onMouseDown={(event: MouseEvent) => event.preventDefault()}
        >
          <Toast.Title class={styles.message}>{options.message}</Toast.Title>
          <Show when={options.action}>
            {(action) => <ToastAction label={action().label} onAction={action().onAction} />}
          </Show>
          <ToastTime
            toastId={props.toastId}
            toast={() => toast}
            duration={duration}
            untilSeen={options.untilSeen ?? false}
          />
        </Toast>
      );
    },
    { region: 'app' },
  );
  open.set(id, undefined);
  for (const oldest of [...open.keys()].slice(0, -LIMIT)) dismissToast(oldest);
  return id;
}

/** Focus that came from the keyboard. */
const KEYBOARD_FOCUS = ':focus-visible';

/** For each toast on screen, what gives it at least `HOLD_DURATION` from now. */
const holds = new Set<() => void>();
const holdAll = () => {
  for (const hold of holds) hold();
};

/**
 * Closes its toast when the time is up.
 *
 * Kobalte's own timer stops for every toast while one has focus or the pointer, or while another
 * window is in front, and a toast that was tapped stayed for good. Here no timer ever stops, and
 * a return to the page starts none again, or a learner who saves words while reading in another
 * window would find the same toasts each time. Only a toast that must be seen (`untilSeen`), or
 * that came while the page was hidden, waits for the learner and gets its time on each return.
 *
 * When the time is up, the page itself is asked, and a toast with the keyboard's focus stays. A
 * pointer that moves over a toast, or presses it, may be on the way to the button, so a toast
 * whose time is almost up gets a moment more. All of them do, so that none drops away from under
 * a moving pointer.
 */
function ToastTime(props: {
  toastId: number;
  toast: () => HTMLElement;
  duration: number;
  untilSeen: boolean;
}) {
  const { close } = useToastContext();
  onSettled(() =>
    untrack(() => {
      const { toastId, duration } = props;
      const toast = props.toast();
      const untilSeen = props.untilSeen || document.hidden;
      let timer: number | undefined;
      let endsAt = 0;
      const wait = (ms: number) => {
        window.clearTimeout(timer);
        timer = window.setTimeout(end, ms);
        endsAt = performance.now() + ms;
      };
      const end = () => {
        const reached = toast.matches(KEYBOARD_FOCUS) || toast.querySelector(KEYBOARD_FOCUS);
        if (reached || (untilSeen && document.hidden)) wait(HOLD_DURATION);
        else close();
      };
      const hold = () => {
        if (endsAt - performance.now() < HOLD_DURATION) wait(HOLD_DURATION);
      };
      const onVisibilityChange = () => {
        if (untilSeen && !document.hidden) wait(duration);
      };
      open.set(toastId, close);
      holds.add(hold);
      wait(duration);
      toast.addEventListener('pointermove', holdAll);
      toast.addEventListener('pointerdown', holdAll);
      document.addEventListener('visibilitychange', onVisibilityChange);
      return () => {
        window.clearTimeout(timer);
        document.removeEventListener('visibilitychange', onVisibilityChange);
        holds.delete(hold);
        open.delete(toastId);
      };
    }),
  );
  return null;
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
 * Closes a toast from outside it, as its own action does. A toast that is not on screen yet has
 * nothing to close: Kobalte marks it instead, and never shows it.
 */
export function dismissToast(id: number): void {
  const close = open.get(id);
  open.delete(id);
  if (close) close();
  else toaster.dismiss(id);
}

/** Removes every toast, for example when the account signs out. */
export function clearToasts(): void {
  open.clear();
  toaster.clear();
}

/**
 * Mount once in the app root. Toasts appear above the tab bar on phones, and above a screen's
 * bottom bar (BottomBar) when it has one, so they never cover its controls.
 */
export function ToastRegion() {
  // Kobalte keeps toasts in one store for the page. They belong to this region: when it goes,
  // so do they, so a later region never shows an old toast or its Undo.
  onCleanup(clearToasts);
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
        limit={LIMIT}
        swipeDirection="down"
      >
        <Toast.List as="div" class={styles.list} />
      </Toast.Region>
    </Portal>
  );
}
