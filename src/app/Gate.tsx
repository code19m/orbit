import type { JSX } from '@solidjs/web';
import { type Accessor, createEffect, createMemo, createSignal, Match, Switch } from 'solid-js';
import { rememberAccount, rememberedAccount } from '~/data/account';
import {
  type Account,
  redirectFailure,
  type SignInError,
  sessionStream,
  signIn,
  signOut,
} from '~/data/auth';
import type { DataConfig } from '~/data/config';
import { connect } from '~/data/firebase';
import { live } from '~/data/live';
import { OUTBOX_PREFIX } from '~/data/outbox';
import { NoAccess, SignIn } from '~/features/auth';
import type { Connection, DevicePrefs } from '~/platform';
import SignedIn, { type SignedInProps } from './SignedIn';

export interface GateProps {
  config: DataConfig;
  connection: Connection;
  prefs: DevicePrefs;
  banners: SignedInProps['banners'];
  children?: JSX.Element;
}

/**
 * Starts Firebase, then shows sign-in, the no-access message or the app (screens.md §2, §3).
 * The address stays as it is, so the screen it names opens after signing in.
 *
 * On a device that remembers its account the app shows at once, with this device's copies of
 * the lists, while Firebase restores the session (ADR 0020).
 */
export default function Gate(props: GateProps) {
  const remembered = rememberedAccount();
  const firebase = connect(props.config, remembered !== null);
  const session = live(() => sessionStream(firebase, remembered));
  const [failure, setFailure] = createSignal<SignInError | null>(null);
  void redirectFailure(firebase).then((error) => setFailure(error));

  const account = createMemo(() => {
    const current = session();
    return current.status === 'signed-in' ? current.account : null;
  });
  // A different account gets a fresh app; the same one keeps it when its session updates.
  const uid = createMemo(() => account()?.uid ?? null);
  createEffect(account, (current) => rememberAccount(current));
  // Signed out, or another account: what the device kept of the last one goes. Changes that the
  // server does not have yet stay, as Firebase can end a session by itself: they are saved when
  // their account is back (ADR 0020). Another one never sees them.
  createEffect(uid, (current, before) => {
    if (current === null || before !== undefined) void firebase.device.clear(OUTBOX_PREFIX);
  });
  const blocked = createMemo(() => {
    const current = session();
    return current.status === 'no-access' ? current.account : null;
  });

  return (
    <Switch>
      <Match when={uid()} keyed>
        {(signedInUid) => (
          <SignedIn
            firebase={firebase}
            uid={signedInUid}
            // Set whenever uid is: both come from the same signed-in session.
            account={account as Accessor<Account>}
            connection={props.connection}
            prefs={props.prefs}
            banners={props.banners}
          >
            {props.children}
          </SignedIn>
        )}
      </Match>
      <Match when={blocked()}>
        {(blockedAccount) => (
          <NoAccess account={blockedAccount()} useAnother={() => signOut(firebase)} />
        )}
      </Match>
      <Match when={session().status === 'signed-out'}>
        <SignIn
          signIn={async () => {
            setFailure(null);
            await signIn(firebase);
          }}
          failure={failure()}
          online={props.connection.online}
        />
      </Match>
    </Switch>
  );
}
