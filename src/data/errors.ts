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

/** Firestore's answers that may be different a moment later, with the same request. */
const TEMPORARY = new Set([
  'aborted',
  'cancelled',
  'deadline-exceeded',
  'failed-precondition',
  'internal',
  'resource-exhausted',
  'unauthenticated',
  'unavailable',
  'unknown',
]);

/**
 * Whether the same write can be sent again after this failure: the server was not reached, was
 * busy, or another write came in between. Anything else is a refusal, which stays one.
 */
export function isTemporary(error: unknown): boolean {
  return error instanceof FirebaseError && TEMPORARY.has(error.code);
}

/** Whether the security rules, or App Check, refused the request. */
export function isDenied(error: unknown): boolean {
  return error instanceof FirebaseError && error.code === 'permission-denied';
}
