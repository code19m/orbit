import { FirebaseError } from 'firebase/app';
import { describe, expect, it } from 'vitest';
import { isDenied, isTemporary, isUnavailable } from './errors';

describe('isUnavailable', () => {
  it('is true for a Firestore failure to reach the server', () => {
    expect(isUnavailable(new FirebaseError('unavailable', 'The client is offline.'))).toBe(true);
  });

  it.each([
    ['another Firestore failure', new FirebaseError('permission-denied', 'Missing permissions.')],
    ['another service’s failure', new FirebaseError('auth/network-request-failed', 'Offline.')],
    ['a bug in the app', new TypeError('Cannot read properties of undefined')],
    ['an error that only looks like it', Object.assign(new Error('x'), { code: 'unavailable' })],
    ['something that is not an error', 'unavailable'],
  ])('is false for %s', (_, error) => {
    expect(isUnavailable(error)).toBe(false);
  });
});

describe('isTemporary', () => {
  it('is true when the same request can work a moment later', () => {
    for (const code of ['unavailable', 'aborted', 'resource-exhausted', 'unauthenticated']) {
      expect(isTemporary(new FirebaseError(code, code))).toBe(true);
    }
  });

  it('is false for a refusal, and for what the app itself says', () => {
    expect(isTemporary(new FirebaseError('permission-denied', 'Refused.'))).toBe(false);
    expect(isTemporary(new FirebaseError('invalid-argument', 'Bad data.'))).toBe(false);
    expect(isTemporary(new Error('Handled on another device.'))).toBe(false);
  });
});

describe('isDenied', () => {
  it('is true only when the rules or App Check refused the request', () => {
    expect(isDenied(new FirebaseError('permission-denied', 'Refused.'))).toBe(true);
    expect(isDenied(new FirebaseError('unavailable', 'Offline.'))).toBe(false);
    expect(isDenied(new Error('permission-denied'))).toBe(false);
  });
});
