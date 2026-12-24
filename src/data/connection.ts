import { disableNetwork, enableNetwork, onSnapshot } from 'firebase/firestore';
import type { Server } from '~/platform';
import { lasting } from './live';
import { type UserStore, userRef } from './store';

/**
 * Firestore's server, as Firestore reaches it. There is no event for that, but a listener that
 * asks for metadata hears when what it has is the server's, and when it stops being so. This one
 * is on the document that the settings listener follows, so it reads nothing more.
 *
 * A server that refuses the listener, such as while App Check has no valid token, counts as not
 * reached: it refuses the lists too, so what is on screen may be old, and nothing can be saved.
 */
export function firestoreServer(store: UserStore): Server {
  return {
    follow: (tell) =>
      lasting<boolean>(
        (next, error) =>
          onSnapshot(
            userRef(store),
            { includeMetadataChanges: true },
            (snapshot) => next(!snapshot.metadata.fromCache),
            (failure) => {
              tell(false);
              error(failure);
            },
          ),
        () => true,
      )(tell, () => {}),
    reconnect: () => {
      // Off and on again: Firestore then starts a new connection without its usual pause.
      void disableNetwork(store.db).then(() => enableNetwork(store.db));
    },
  };
}
