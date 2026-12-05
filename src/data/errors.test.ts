import { FirebaseError } from 'firebase/app';
import { describe, expect, it } from 'vitest';
import { isUnavailable } from './errors';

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
