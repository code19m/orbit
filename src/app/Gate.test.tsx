import { flush, Loading } from 'solid-js';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { rememberAccount, rememberedAccount } from '~/data/account';
import { type Account, type Session, sessionStream } from '~/data/auth';
import type { DataConfig } from '~/data/config';
import { connect, type Services } from '~/data/firebase';
import type { Connection, DevicePrefs } from '~/platform';
import { memoryDevice } from '~/test/device';
import { renderTest } from '~/test/render';
import Gate from './Gate';

vi.mock('~/data/firebase', () => ({ connect: vi.fn() }));
vi.mock('~/data/auth', () => ({
  redirectFailure: async () => null,
  sessionStream: vi.fn(),
  signIn: vi.fn(),
  signOut: vi.fn(),
}));
vi.mock('./SignedIn', () => ({
  default: (props: { uid: string }) => <p>The app of {props.uid}</p>,
}));

const account = (uid: string): Account => ({ uid, name: uid, email: null, photoUrl: null });
const signedIn = (uid: string): Session => ({ status: 'signed-in', account: account(uid) });
const signedOut: Session = { status: 'signed-out' };

/** What each account keeps on this device: a copy of a list, and a change that is not saved. */
const keysOf = (uid: string) => [`${uid}/topics`, `outbox/${uid}/1`];

let values: Map<string, unknown>;

beforeEach(() => {
  localStorage.clear();
  values = new Map();
});

/** Opens the app on a device that remembers `remembered`; the session then changes with `next`. */
function open(remembered: string | null) {
  rememberAccount(remembered === null ? null : account(remembered));
  let next = (_session: Session) => {};
  vi.mocked(sessionStream).mockImplementation((_services, start) => (send) => {
    next = send;
    if (start) send({ status: 'signed-in', account: start });
    return () => {};
  });
  vi.mocked(connect).mockReturnValue({ device: memoryDevice(values) } as Services);
  renderTest(() => (
    <Loading>
      <Gate
        config={{} as DataConfig}
        connection={{ online: () => true, stuck: () => false } as Connection}
        prefs={{} as DevicePrefs}
        banners={() => undefined}
      />
    </Loading>
  ));
  flush();
  return async (session: Session) => {
    next(session);
    flush();
    await Promise.resolve();
  };
}

const keep = (...uids: string[]) => {
  for (const key of uids.flatMap(keysOf)) values.set(key, key);
};
const kept = () => [...values.keys()].sort();
const shown = () => document.body.textContent;

describe('Gate', () => {
  it('shows the app of the account this device remembers at once, with what it keeps', () => {
    keep('alice');
    open('alice');
    expect(shown()).toContain('The app of alice');
    expect(kept()).toEqual(keysOf('alice'));
  });

  it('removes the copies when the session ends, but not the changes the server lacks', async () => {
    keep('alice');
    const change = open('alice');
    // The learner signed out, Firebase ended the session by itself, or access was taken away.
    await change(signedOut);
    expect(shown()).toContain('Continue with Google');
    expect(kept()).toEqual(['outbox/alice/1']);
    expect(rememberedAccount()).toBeNull();

    // They are saved once the learner is back.
    await change(signedIn('alice'));
    expect(shown()).toContain('The app of alice');
    expect(kept()).toEqual(['outbox/alice/1']);
    expect(rememberedAccount()).toEqual(account('alice'));
  });

  it('removes the copies of the account before when another one signs in', async () => {
    keep('alice');
    const change = open('alice');
    await change(signedIn('bob'));
    expect(shown()).toContain('The app of bob');
    expect(kept()).toEqual(['outbox/alice/1']);
  });

  it('removes copies that are left over at a start without a session', async () => {
    keep('alice');
    const change = open(null);
    await change(signedOut);
    expect(kept()).toEqual(['outbox/alice/1']);
  });

  it('keeps everything when the session of the same account changes', async () => {
    keep('alice');
    const change = open('alice');
    await change({ status: 'signed-in', account: { ...account('alice'), name: 'Alice B.' } });
    expect(kept()).toEqual(keysOf('alice'));
  });
});
