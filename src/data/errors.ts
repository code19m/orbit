import { FirebaseError } from 'firebase/app';

/** Firestore's code, also for a transaction after its last try, and Auth's for a new token. */
const NOT_REACHED = new Set(['unavailable', 'auth/network-request-failed']);

/**
 * Whether a read or a write failed only because the server could not be reached: the device is
 * offline, the connection dropped, or Firestore has not reconnected yet.
 */
export function isUnavailable(error: unknown): boolean {
  return error instanceof FirebaseError && NOT_REACHED.has(error.code);
}

/** Whether the security rules, or App Check, refused the request. */
export function isDenied(error: unknown): boolean {
  return error instanceof FirebaseError && error.code === 'permission-denied';
}

/** Whether Firestore cannot store what it was given. */
export function isInvalid(error: unknown): boolean {
  return error instanceof FirebaseError && error.code === 'invalid-argument';
}

/**
 * A change that can never be saved, however often it is sent: what is stored has moved on, or
 * the change itself is not valid. Any other failure can pass, whatever it is: no connection, a
 * busy server, code that did not load. So only this one ends a change that waits (outbox.ts).
 */
export class RefusedError extends Error {
  constructor(message: string, options?: { cause: unknown }) {
    super(message, options);
    this.name = 'RefusedError';
  }
}
