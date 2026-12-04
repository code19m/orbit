import type { JSX } from '@solidjs/web';
import { type Accessor, createMemo, createSignal, Match, Switch } from 'solid-js';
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
import { NoAccess, SignIn } from '~/features/auth';
import type { DevicePrefs } from '~/platform';
import SignedIn from './SignedIn';

export interface GateProps {
  config: DataConfig;
  online: Accessor<boolean>;
  prefs: DevicePrefs;
  banners: () => JSX.Element;
  children?: JSX.Element;
}

/**
 * Starts Firebase, then shows sign-in, the no-access message or the app (screens.md §2, §3).
 * The address stays as it is, so the screen it names opens after signing in.
 */
export default function Gate(props: GateProps) {
  const firebase = connect(props.config);
  const session = live(() => sessionStream(firebase));
  const [failure, setFailure] = createSignal<SignInError | null>(null);
  void redirectFailure(firebase).then((error) => setFailure(error));

  const account = createMemo(() => {
    const current = session();
    return current.status === 'signed-in' ? current.account : null;
  });
  // A different account gets a fresh app; the same one keeps it when its session updates.
  const uid = createMemo(() => account()?.uid ?? null);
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
            online={props.online}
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
          online={props.online}
        />
      </Match>
    </Switch>
  );
}
