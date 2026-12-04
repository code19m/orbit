import { FirebaseError } from 'firebase/app';
import {
  AuthErrorCodes,
  signOut as firebaseSignOut,
  GoogleAuthProvider,
  getRedirectResult,
  onAuthStateChanged,
  signInWithPopup,
  signInWithRedirect,
  type User,
} from 'firebase/auth';
import { doc, getDoc } from 'firebase/firestore';
import type { Services } from './firebase';
import type { Source } from './live';

/** The signed-in Google account, as the app shows it. */
export interface Account {
  uid: string;
  name: string | null;
  email: string | null;
  photoUrl: string | null;
}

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
async function hasAccess(services: Services, uid: string): Promise<boolean> {
  try {
    return (await getDoc(doc(services.db, 'access', uid))).exists();
  } catch (error) {
    if (code(error) === 'permission-denied') return false;
    throw error;
  }
}

/**
 * Follows the session: sign-in, sign-out and the allowlist check. A slow check for an account
 * that has since signed out is ignored.
 */
export function sessionStream(services: Services): Source<Session> {
  return (next, error) => {
    let latest = 0;
    const unsubscribe = onAuthStateChanged(services.auth, (user) => {
      const check = ++latest;
      if (!user) {
        next({ status: 'signed-out' });
        return;
      }
      hasAccess(services, user.uid).then(
        (allowed) => {
          if (check !== latest) return;
          next({ status: allowed ? 'signed-in' : 'no-access', account: toAccount(user) });
        },
        (failure: unknown) => {
          if (check === latest) error(failure);
        },
      );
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
 */
export async function signIn(services: Services): Promise<void> {
  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({ prompt: 'select_account' });
  try {
    await signInWithPopup(services.auth, provider);
  } catch (error) {
    switch (code(error)) {
      case AuthErrorCodes.POPUP_CLOSED_BY_USER:
      case AuthErrorCodes.EXPIRED_POPUP_REQUEST:
        return;
      case AuthErrorCodes.POPUP_BLOCKED:
        await signInWithRedirect(services.auth, provider).catch((failure: unknown) => {
          throw toSignInError(failure);
        });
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
    await getRedirectResult(services.auth);
    return null;
  } catch (error) {
    return code(error) === AuthErrorCodes.REDIRECT_CANCELLED_BY_USER ? null : toSignInError(error);
  }
}

export function signOut(services: Services): Promise<void> {
  return firebaseSignOut(services.auth);
}
