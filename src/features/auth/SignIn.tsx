import type { JSX } from '@solidjs/web';
import { type Accessor, createSignal, For, onCleanup, Show } from 'solid-js';
import { type Account, SignInError } from '~/data/auth';
import { Button } from '~/ui';
import { Logo } from './Logo';
import styles from './SignIn.module.css';

const MESSAGES = {
  network: 'Could not sign in. Check your connection and try again.',
  failed: 'Could not sign in. Try again in a moment.',
} as const;

const messageFor = (error: unknown) =>
  MESSAGES[error instanceof SignInError ? error.reason : 'failed'];

/**
 * How long a sign-in may wait while the page is in front (screens.md §3). Before the popup
 * opens, Firebase loads Google's script with no time limit, so a script that never arrives
 * would keep the button busy for ever. The open popup takes the focus, or, on some phones and
 * in-app browsers, opens as a tab that hides the page. So the wait stops while the learner
 * chooses an account, for as long as that takes, and starts again when the page is back in
 * front. 15 s is more than the 10 s Firebase takes on the web to notice a closed popup (a
 * check every 2 s, then 8 s for a late answer), so closing the popup still shows nothing.
 */
const WAIT_MS = 15_000;

/** What Orbit does with an item, as the stops of its route line. */
const STOPS = ['Capture', 'Check', 'Practise'];

function Panel(props: { children: JSX.Element }) {
  return (
    <main class={styles.page}>
      <div class={styles.panel}>
        <Logo tile class={styles.logo} />
        <h1 class={styles.name}>Orbit</h1>
        {props.children}
      </div>
    </main>
  );
}

export interface SignInProps {
  signIn: () => Promise<void>;
  /** A redirect sign-in that failed before this page loaded. */
  failure?: SignInError | null | undefined;
  online: Accessor<boolean>;
}

/**
 * Signing in with Google (screens.md §3). A closed popup is not an error. A sign-in that waits
 * too long stops waiting; if it ends later, a success still clears the message.
 */
export function SignIn(props: SignInProps) {
  const [busy, setBusy] = createSignal(false);
  const [error, setError] = createSignal<string | null>(null);
  const message = () => error() ?? (props.failure ? messageFor(props.failure) : null);

  // Each press is a new try. A try that ran out of time, or that a newer one replaced, can
  // still end later. A signal shows a new value only after the next flush, so these are plain.
  let tries = 0;
  let waiting = false;
  let timer: ReturnType<typeof setTimeout> | undefined;

  const pause = () => {
    clearTimeout(timer);
    timer = undefined;
  };
  const stopWaiting = () => {
    waiting = false;
    pause();
    setBusy(false);
  };
  const wait = () => {
    pause();
    timer = setTimeout(() => {
      stopWaiting();
      setError(MESSAGES.network);
    }, WAIT_MS);
  };
  // Only a paused wait starts again: coming back to a tab sends a visibility change and a focus.
  const resume = () => {
    if (waiting && timer === undefined) wait();
  };
  const onVisibility = () => {
    if (document.visibilityState === 'hidden') pause();
    else resume();
  };
  window.addEventListener('blur', pause);
  window.addEventListener('focus', resume);
  document.addEventListener('visibilitychange', onVisibility);
  onCleanup(() => {
    window.removeEventListener('blur', pause);
    window.removeEventListener('focus', resume);
    document.removeEventListener('visibilitychange', onVisibility);
    pause();
  });

  const start = async () => {
    if (waiting) return;
    const mine = ++tries;
    // Only the latest try, before its wait ran out, ends the wait or shows a failure: after
    // the wait, its message already says what to do.
    const current = () => mine === tries && waiting;
    waiting = true;
    setBusy(true);
    setError(null);
    wait();
    try {
      await props.signIn();
      // Firebase signs the learner in even after the wait ran out, so the message goes.
      setError(null);
    } catch (failure) {
      if (current()) setError(messageFor(failure));
    } finally {
      if (current()) stopWaiting();
    }
  };

  return (
    <Panel>
      <ol class={styles.route} aria-label="How Orbit works">
        <For each={STOPS}>{(stop) => <li class={styles.stop}>{stop}</li>}</For>
      </ol>
      <Button block busy={busy()} disabled={!props.online()} onClick={start}>
        Continue with Google
      </Button>
      <Show when={!props.online()}>
        <p class={styles.note}>No connection. Signing in needs the internet.</p>
      </Show>
      <Show when={message()}>
        {(text) => (
          <p class={styles.error} role="alert">
            {text()}
          </p>
        )}
      </Show>
    </Panel>
  );
}

/** A Google account that is not on this copy's allowlist (ADR 0009). */
export function NoAccess(props: { account: Account; useAnother: () => Promise<void> }) {
  const [busy, setBusy] = createSignal(false);
  const [failed, setFailed] = createSignal(false);
  let inFlight = false;
  const leave = async () => {
    if (inFlight) return;
    inFlight = true;
    setBusy(true);
    setFailed(false);
    try {
      await props.useAnother();
    } catch {
      setFailed(true);
    } finally {
      inFlight = false;
      setBusy(false);
    }
  };
  return (
    <Panel>
      <p class={styles.lead}>This account does not have access to this copy of Orbit.</p>
      <Show when={props.account.email}>{(email) => <p class={styles.account}>{email()}</p>}</Show>
      <Button block variant="secondary" busy={busy()} onClick={leave}>
        Use another account
      </Button>
      <Show when={failed()}>
        <p class={styles.error} role="alert">
          Could not sign out. Try again in a moment.
        </p>
      </Show>
    </Panel>
  );
}
