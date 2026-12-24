import { FirebaseError } from 'firebase/app';
import { describe, expect, it } from 'vitest';
import { isDenied, isInvalid, isUnavailable } from './errors';

it('isUnavailable is true for a sign-in token that could not be renewed', () => {
  expect(isUnavailable(new FirebaseError('auth/network-request-failed', 'Offline.'))).toBe(true);
});

describe.each([
  ['isUnavailable', isUnavailable, 'unavailable'],
  ['isDenied', isDenied, 'permission-denied'],
  ['isInvalid', isInvalid, 'invalid-argument'],
])('%s', (_, check, code) => {
  it('is true for the Firestore failure it names', () => {
    expect(check(new FirebaseError(code, 'What Firestore says.'))).toBe(true);
  });

  it.each([
    ['another Firestore failure', new FirebaseError('aborted', 'Another write came first.')],
    ['another service’s failure', new FirebaseError(`auth/${code}`, 'Offline.')],
    ['a bug in the app', new TypeError('Cannot read properties of undefined')],
    ['an error that only looks like it', Object.assign(new Error('x'), { code })],
    ['something that is not an error', code],
  ])('is false for %s', (_, error) => {
    expect(check(error)).toBe(false);
  });
});
