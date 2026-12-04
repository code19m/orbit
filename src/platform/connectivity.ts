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
 * Under an owner, the listeners go when the owner is disposed. Without one, they last as long as
 * the page, which suits a single app-wide instance.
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
