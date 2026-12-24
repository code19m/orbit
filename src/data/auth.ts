import { FirebaseError } from 'firebase/app';
import {
  AuthErrorCodes,
  browserPopupRedirectResolver,
  signOut as firebaseSignOut,
  GoogleAuthProvider,
  getRedirectResult,
  onAuthStateChanged,
  signInWithPopup,
  signInWithRedirect,
  type User,
} from 'firebase/auth';
import { getDoc } from 'firebase/firestore';
import type { Account } from './account';
import { isDenied } from './errors';
import type { Services } from './firebase';
import type { Source } from './live';
import { accessRef } from './store';

export type { Account } from './account';

/**
 * Who is using the app. `no-access` is a signed-in account without an allowlist entry
 * (ADR 0009): the app shows that this copy of Orbit is private.
 */
export type Session =
  | { status: 'signed-out' }
  | { status: 'no-access'; account: Account }
  | { status: 'signed-in'; account: Account };

const toAccount = (user: User): Account => ({
  uid: user.uid,
  name: user.displayName,
  email: user.email,
  photoUrl: user.photoURL,
});

const code = (error: unknown): string | null =>
  error instanceof FirebaseError ? error.code : null;

/** True when the allowlist entry access/{uid} exists. Rules deny reading anyone else's. */
async function hasAccess({ db }: Services, uid: string): Promise<boolean> {
  return (await getDoc(accessRef({ db, uid }))).exists();
}

/**
 * Follows the session: sign-in, sign-out and the allowlist check. A slow check for an account
 * that has since signed out is ignored.
 *
 * The account this device remembers is signed in from the start (ADR 0020): its app shows while
 * Firebase restores the session and checks the allowlist. That gives nothing away, as the rules
 * check both for every read and write. So a check that fails changes nothing for it, without a
 * connection or while App Check has no valid token; only the answer that it is not on the list
 * does. Another account waits for the check, and has no access when it is refused.
 */
export function sessionStream(
  services: Services,
  remembered: Account | null = null,
): Source<Session> {
  return (next, error) => {
    let latest = 0;
    let shown = remembered?.uid;
    if (remembered) next({ status: 'signed-in', account: remembered });
    const unsubscribe = onAuthStateChanged(services.auth, (user) => {
      const check = ++latest;
      if (!user) {
        shown = undefined;
        next({ status: 'signed-out' });
        return;
      }
      const account = toAccount(user);
      const known = user.uid === shown;
      if (known) next({ status: 'signed-in', account });
      const answer = (allowed: boolean) => {
        if (check !== latest || (known && allowed)) return;
        shown = allowed ? user.uid : undefined;
        next({ status: allowed ? 'signed-in' : 'no-access', account });
      };
      hasAccess(services, user.uid).then(answer, (failure: unknown) => {
        if (check !== latest || known) return;
        if (isDenied(failure)) answer(false);
        else error(failure);
      });
    });
    return () => {
      latest = Number.NaN;
      unsubscribe();
    };
  };
}

export type SignInFailure = 'network' | 'failed';

/** A sign-in that did not work; `reason` picks the message. */
export class SignInError extends Error {
  constructor(
    readonly reason: SignInFailure,
    options?: { cause: unknown },
  ) {
    super(`Sign-in failed (${reason})`, options);
    this.name = 'SignInError';
  }
}

const toSignInError = (error: unknown) =>
  new SignInError(code(error) === AuthErrorCodes.NETWORK_REQUEST_FAILED ? 'network' : 'failed', {
    cause: error,
  });

/**
 * Signs in with Google in a popup. When the browser blocks the popup, it switches to a
 * full-page redirect; the redirect needs the Hosting domain's auth handler among the OAuth
 * client's redirect URIs (architecture.md §6). Closing the popup is not an error.
 *
 * Each call names what opens the popup, because Auth starts without it on a device that
 * remembers an account (firebase.ts).
 */
export async function signIn(services: Services): Promise<void> {
  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({ prompt: 'select_account' });
  try {
    await signInWithPopup(services.auth, provider, browserPopupRedirectResolver);
  } catch (error) {
    switch (code(error)) {
      case AuthErrorCodes.POPUP_CLOSED_BY_USER:
      case AuthErrorCodes.EXPIRED_POPUP_REQUEST:
        return;
      case AuthErrorCodes.POPUP_BLOCKED:
        await signInWithRedirect(services.auth, provider, browserPopupRedirectResolver).catch(
          (failure: unknown) => {
            throw toSignInError(failure);
          },
        );
        return;
      default:
        throw toSignInError(error);
    }
  }
}

/**
 * After a redirect sign-in, the page loads again; this reports a failed redirect so the sign-in
 * screen can say so. Returns null when there was none or it worked.
 */
export async function redirectFailure(services: Services): Promise<SignInError | null> {
  try {
    await getRedirectResult(services.auth, browserPopupRedirectResolver);
    return null;
  } catch (error) {
    return code(error) === AuthErrorCodes.REDIRECT_CANCELLED_BY_USER ? null : toSignInError(error);
  }
}

export function signOut(services: Services): Promise<void> {
  return firebaseSignOut(services.auth);
}

/**
 * Resolves once the session has a token that is still valid; renews one that has run out. Asked
 * for before a transaction: without a connection the renewal fails here, where it does no harm.
 * Inside a transaction Firestore never answers after that failure.
 */
export async function validToken({ auth }: Services): Promise<void> {
  await auth.authStateReady();
  await auth.currentUser?.getIdToken();
}
