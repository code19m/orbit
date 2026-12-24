import { type Accessor, createSignal, getOwner, onCleanup } from 'solid-js';

/** The parts of `window` that a connection reads. Tests pass a fake. */
export interface ConnectionWindow {
  readonly navigator: { readonly onLine: boolean };
  readonly document: {
    readonly visibilityState: DocumentVisibilityState;
    addEventListener(type: 'visibilitychange', listener: () => void): void;
    removeEventListener(type: 'visibilitychange', listener: () => void): void;
  };
  addEventListener(type: 'online' | 'offline', listener: () => void): void;
  removeEventListener(type: 'online' | 'offline', listener: () => void): void;
}

/** The server that the app needs, as whatever talks to it sees it. */
export interface Server {
  /** Calls `tell` each time it can or cannot be reached any more, until the result is called. */
  follow: (tell: (reached: boolean) => void) => () => void;
  /** Tries to reach it now, not after the pause that follows a failed try. */
  reconnect: () => void;
}

export interface Connection {
  /** False while the server cannot be reached, as far as the app can tell. */
  online: Accessor<boolean>;
  /**
   * True when the server has not been reached for a while although the device has a network.
   * Something this visit started with may be in the way, so loading the app again can help.
   */
  stuck: Accessor<boolean>;
  /** Asks this server from now on, until the returned function is called. */
  follow: (server: Server) => () => void;
}

/** How long the server may take for its first answer. */
const FIRST_ANSWER_MS = 10_000;
/** How long a dropped connection may take to come back before the app says that it is gone. */
const DROP_MS = 2_000;
/** How long a device with a network may do without the server before it is {@link Connection.stuck}. */
const STUCK_MS = 30_000;

/**
 * Whether the app has a connection. It drives the "No connection" banner, and decides what waits
 * for one (architecture §7).
 *
 * The browser knows only whether the device has a network. It reports one behind the login page
 * of a hotel's Wi-Fi, and where there is no signal; behind some VPNs on Windows it reports none
 * while the network works. So its word counts only until the server that the app follows has
 * given its own. The two agree on one thing: when neither has a connection, it is gone at once.
 *
 * `app/` creates one instance and shares it. Under an owner, the listeners go when the owner is
 * disposed. Without one, they last as long as the page.
 */
export function createConnection(win: ConnectionWindow = window): Connection {
  // Following starts while the app is created, and may change what shows.
  const [online, setOnline] = createSignal(win.navigator.onLine, { ownedWrite: true });
  const [stuck, setStuck] = createSignal(false, { ownedWrite: true });
  let server: Server | undefined;
  /** What the server said last; undefined before its first answer. */
  let reached: boolean | undefined;
  let timers: ReturnType<typeof setTimeout>[] = [];

  /** Runs `show` after `ms`, unless something new is known by then. */
  const later = (ms: number, show: () => void) => {
    timers.push(setTimeout(show, ms));
  };
  const forget = () => {
    for (const timer of timers) clearTimeout(timer);
    timers = [];
  };

  const update = () => {
    forget();
    setStuck(false);
    const hasNetwork = win.navigator.onLine;
    if (reached === true || !hasNetwork || !server) {
      setOnline(reached === true || hasNetwork);
      return;
    }
    const isFirst = reached === undefined;
    if (isFirst) setOnline(true);
    later(isFirst ? FIRST_ANSWER_MS : DROP_MS, () => setOnline(false));
    later(STUCK_MS, () => setStuck(true));
  };

  // Phones cut the connection of an app in the background. The learner who comes back should
  // not wait for the next try, which can be a minute away.
  const onVisibility = () => {
    if (win.document.visibilityState !== 'visible' || reached !== false) return;
    server?.reconnect();
    update();
  };

  win.addEventListener('online', update);
  win.addEventListener('offline', update);
  win.document.addEventListener('visibilitychange', onVisibility);
  if (getOwner()) {
    onCleanup(() => {
      forget();
      win.removeEventListener('online', update);
      win.removeEventListener('offline', update);
      win.document.removeEventListener('visibilitychange', onVisibility);
    });
  }

  return {
    online,
    stuck,
    follow(next) {
      server = next;
      reached = undefined;
      update();
      const stop = next.follow((value) => {
        // The same answer again is no news: a server that keeps refusing is not a new drop.
        if (value === reached) return;
        reached = value;
        update();
      });
      return () => {
        stop();
        server = undefined;
        reached = undefined;
        update();
      };
    },
  };
}
