import type { FirebaseApp } from 'firebase/app';
import { FirebaseError } from 'firebase/app';
import {
  type Auth,
  AuthErrorCodes,
  signInWithPopup,
  signInWithRedirect,
  type User,
} from 'firebase/auth';
import type { Firestore } from 'firebase/firestore';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { type Session, sessionStream, signIn } from './auth';
import type { Services } from './firebase';

/**
 * Firebase Auth needs a browser for sign-in, so these tests replace the calls that reach
 * Google and Firestore with controllable fakes and check what the app does with the answers.
 */
const fake = vi.hoisted(() => ({
  authListener: undefined as ((user: unknown) => void) | undefined,
  /** The allowlist read for each uid: whether access/{uid} exists, or the read's error. */
  access: new Map<string, () => Promise<{ exists: () => boolean }>>(),
}));

vi.mock('firebase/auth', async (original) => ({
  ...(await original<typeof import('firebase/auth')>()),
  onAuthStateChanged: (_auth: unknown, listener: (user: unknown) => void) => {
    fake.authListener = listener;
    return () => {};
  },
  signInWithPopup: vi.fn(),
  signInWithRedirect: vi.fn(),
}));

vi.mock('firebase/firestore', async (original) => ({
  ...(await original<typeof import('firebase/firestore')>()),
  doc: (_db: unknown, ...path: string[]) => path.join('/'),
  getDoc: (path: string) => {
    const read = fake.access.get(path.replace('access/', ''));
    if (!read) throw new Error(`Unexpected read of ${path}`);
    return read();
  },
}));

const services = { app: {} as FirebaseApp, auth: {} as Auth, db: {} as Firestore } as Services;
const user = (uid: string) => ({ uid, displayName: uid, email: null, photoURL: null }) as User;

const found = (exists: boolean) => () => Promise.resolve({ exists: () => exists });
const failed = (code: string) => () => Promise.reject(new FirebaseError(code, code));

function deferred<T>() {
  let resolve: (value: T) => void = () => {};
  let reject: (error: unknown) => void = () => {};
  const promise = new Promise<T>((done, fail) => {
    resolve = done;
    reject = fail;
  });
  return { promise, resolve, reject };
}

/** Follows the session; returns what it reported so far. */
function follow() {
  const sessions: Session[] = [];
  const errors: unknown[] = [];
  sessionStream(services)(
    (session) => sessions.push(session),
    (error) => errors.push(error),
  );
  const signInAs = (account: User | null) => fake.authListener?.(account);
  return { sessions, errors, signInAs };
}

const settled = () => new Promise((resolve) => setTimeout(resolve, 0));

beforeEach(() => {
  fake.access.clear();
  vi.clearAllMocks();
});

describe('sessionStream', () => {
  it.each([
    ['with an allowlist entry is signed in', found(true), 'signed-in'],
    ['without an entry has no access', found(false), 'no-access'],
    [
      'whose entry the rules refuse to show has no access',
      failed('permission-denied'),
      'no-access',
    ],
  ])('an account %s', async (_, read, status) => {
    fake.access.set('alice', read);
    const { sessions, errors, signInAs } = follow();
    signInAs(user('alice'));
    await settled();
    expect(sessions).toEqual([{ status, account: expect.objectContaining({ uid: 'alice' }) }]);
    expect(errors).toEqual([]);
  });

  it('reports a failed allowlist check as an error, not as no access', async () => {
    fake.access.set('alice', failed('unavailable'));
    const { sessions, errors, signInAs } = follow();
    signInAs(user('alice'));
    await settled();
    expect(sessions).toEqual([]);
    expect(errors).toHaveLength(1);
  });

  it('ignores a slow check for an account that has signed out or changed since', async () => {
    const slow = deferred<{ exists: () => boolean }>();
    fake.access.set('alice', () => slow.promise);
    fake.access.set('bob', found(false));
    const { sessions, signInAs } = follow();

    signInAs(user('alice'));
    signInAs(null);
    signInAs(user('bob'));
    await settled();
    slow.resolve({ exists: () => true });
    await settled();

    expect(sessions.map((session) => session.status)).toEqual(['signed-out', 'no-access']);
    expect(sessions[1]).toMatchObject({ account: { uid: 'bob' } });
  });
});

describe('signIn', () => {
  it('switches to a full-page redirect when the browser blocks the popup', async () => {
    vi.mocked(signInWithPopup).mockRejectedValue(
      new FirebaseError(AuthErrorCodes.POPUP_BLOCKED, 'Popup blocked'),
    );
    vi.mocked(signInWithRedirect).mockResolvedValue(undefined as never);
    await signIn(services);
    expect(signInWithRedirect).toHaveBeenCalledOnce();
  });

  it('treats a popup the learner closed as no sign-in, not as a failure', async () => {
    vi.mocked(signInWithPopup).mockRejectedValue(
      new FirebaseError(AuthErrorCodes.POPUP_CLOSED_BY_USER, 'Closed'),
    );
    await expect(signIn(services)).resolves.toBeUndefined();
    expect(signInWithRedirect).not.toHaveBeenCalled();
  });
});
