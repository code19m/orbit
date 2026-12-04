import { type Accessor, createSignal, getOwner, onCleanup } from 'solid-js';

/** The parts of `window` that connectivity reads. Tests pass a fake. */
export interface OnlineWindow {
  readonly navigator: { readonly onLine: boolean };
  addEventListener(type: 'online' | 'offline', listener: () => void): void;
  removeEventListener(type: 'online' | 'offline', listener: () => void): void;
}

/**
 * True while the browser reports a connection. It drives the "No connection" banner and disables
 * saving and AI actions, so no write waits in memory (architecture §7).
 *
 * `false` can be wrong: on Windows behind a VPN or a firewall, browsers can report no connection
 * while the network works. So treat it as a hint for the banner: block only what ADR 0008 names
 * (writes and AI calls), and never hide content or stop reading data because of it.
 *
 * `app/` creates one instance and shares it through context. Under an owner, the listeners go
 * when the owner is disposed. Without one, they last as long as the page.
 */
export function createOnline(win: OnlineWindow = window): Accessor<boolean> {
  const [online, setOnline] = createSignal(win.navigator.onLine);
  const goOnline = () => setOnline(true);
  const goOffline = () => setOnline(false);
  win.addEventListener('online', goOnline);
  win.addEventListener('offline', goOffline);
  if (getOwner()) {
    onCleanup(() => {
      win.removeEventListener('online', goOnline);
      win.removeEventListener('offline', goOffline);
    });
  }
  return online;
}
