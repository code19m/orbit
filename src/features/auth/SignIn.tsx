import type { JSX } from '@solidjs/web';
import { type Accessor, createSignal, Show } from 'solid-js';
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

function Panel(props: { children: JSX.Element }) {
  return (
    <main class={styles.page}>
      <div class={styles.panel}>
        <Logo class={styles.logo} />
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

/** Signing in with Google (screens.md §3). A closed popup is not an error. */
export function SignIn(props: SignInProps) {
  const [busy, setBusy] = createSignal(false);
  const [error, setError] = createSignal<string | null>(null);
  const message = () => error() ?? (props.failure ? messageFor(props.failure) : null);

  let inFlight = false;
  const start = async () => {
    if (inFlight) return;
    inFlight = true;
    setBusy(true);
    setError(null);
    try {
      await props.signIn();
    } catch (failure) {
      setError(messageFor(failure));
    } finally {
      inFlight = false;
      setBusy(false);
    }
  };

  return (
    <Panel>
      <p class={styles.lead}>
        Keep what you learn. Capture it, check the card, practise a few minutes at a time.
      </p>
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
