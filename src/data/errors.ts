import { FirebaseError } from 'firebase/app';

/**
 * Whether a Firestore read or write failed only because the server could not be reached: the
 * device is offline, the connection dropped, or Firestore has not reconnected yet. Firestore
 * gives such a failure the code `unavailable`, also a transaction after its last try. Other
 * Firebase services put their name before their codes (`auth/…`), so the code is Firestore's.
 */
export function isUnavailable(error: unknown): boolean {
  return error instanceof FirebaseError && error.code === 'unavailable';
}
