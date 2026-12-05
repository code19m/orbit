import { type Accessor, createSignal } from 'solid-js';

/** How often an app that stays open asks the server for a new version. */
export const CHECK_EVERY_MS = 60 * 60 * 1000;

/** A new version of the app, waiting in the service worker (ADR 0008). */
export interface UpdateState {
  ready: Accessor<boolean>;
  /** Switches to the new version and reloads this tab. */
  apply: () => void;
}

/** The part of a service worker this module uses. */
export interface NextWorker {
  readonly state: string;
  addEventListener(type: 'statechange', listener: () => void): void;
}

/** The part of the service worker registration this module uses. */
export interface Registration {
  /** The new version, installed and waiting to take over. */
  readonly waiting: NextWorker | null;
  /** Fetches the worker script; a changed one installs, waits and calls `onNeedRefresh`. */
  update(): Promise<unknown>;
}

/** The part of vite-plugin-pwa's `registerSW` options this module uses. */
export interface RegisterOptions {
  immediate: boolean;
  /** A new version is installed and waits. */
  onNeedRefresh: () => void;
  /** The new version now controls this tab, from this tab's Reload or another tab's. */
  onNeedReload: () => void;
  /** The worker is registered. `registration` is missing when the browser gave none. */
  onRegisteredSW: (swScriptUrl: string, registration: Registration | undefined) => void;
}

/** Registers the service worker; the result asks the waiting version to take over. */
export type RegisterSW = (options: RegisterOptions) => () => Promise<void>;

/** The parts of `window` this module uses. Tests pass a fake. */
export interface UpdateHost {
  setInterval(run: () => void, ms: number): unknown;
  document: {
    readonly visibilityState: DocumentVisibilityState;
    addEventListener(type: 'visibilitychange', listener: () => void): void;
  };
  navigator: {
    readonly onLine: boolean;
    readonly serviceWorker?: { readonly controller: object | null };
  };
}

/**
 * Update handling for one tab. The worker is in "prompt" mode, so a new version never
 * reloads a page by itself: the app shows a banner, and Reload switches to it.
 *
 * Every open tab is told when the new version takes over. Only the tab whose Reload was
 * pressed reloads at once; the others keep their banner, so a practice session or an
 * unsaved edit in another tab is never cut short.
 */
export function createUpdate(
  register: RegisterSW,
  reload: () => void,
  host: UpdateHost = window,
): UpdateState {
  const [ready, setReady] = createSignal(false);
  let registration: Registration | undefined;
  let applying = false;
  let switched = false;
  // Read once, before registering, as workbox-window does: it tells this tab that the new
  // version took over (onNeedReload) only if a worker controlled the page at that moment.
  // Reading it again later could disagree, and then nothing would reload the page.
  const controlled = Boolean(host.navigator.serviceWorker?.controller);

  const takeOver = register({
    immediate: true,
    onNeedRefresh: () => setReady(true),
    onNeedReload: () => {
      switched = true;
      if (applying) reload();
      else setReady(true);
    },
    onRegisteredSW: (_url, found) => {
      registration = found;
      if (found) checkWhileOpen(found, host);
    },
  });

  return {
    ready,
    apply: () => {
      // Another tab already switched: only this page is left on the old version.
      if (switched) {
        reload();
        return;
      }
      applying = true;
      // A page that no worker controls (the first visit, or a hard reload) is never told that
      // the new version took over, so it watches the new worker itself. When a newer deploy
      // replaces that worker first, it becomes "redundant": reloading then loads the newest.
      if (!controlled) {
        const next = registration?.waiting;
        if (!next) {
          reload();
          return;
        }
        next.addEventListener('statechange', () => {
          if (next.state === 'activated' || next.state === 'redundant') reload();
        });
      }
      void takeOver();
    },
  };
}

/**
 * The browser looks for a new version only when a page loads, and an installed app on a phone
 * can stay open for days. So an open app also looks when it is shown again, and every hour
 * while it is in front: its code then never lags far behind newly deployed rules. A check is
 * one request for the worker script. What it finds waits for Reload, as above.
 */
function checkWhileOpen(registration: Registration, host: UpdateHost): void {
  let checking = false;
  const check = () => {
    if (checking || host.document.visibilityState !== 'visible' || !host.navigator.onLine) return;
    checking = true;
    // A failed check (the connection dropped, the server did not answer) changes nothing;
    // the next one tries again.
    registration.update().then(
      () => {
        checking = false;
      },
      () => {
        checking = false;
      },
    );
  };
  // Never removed, on purpose: the listener and the timer live as long as the app.
  // createUpdate runs once per page load (main.tsx), so they are never added twice.
  host.document.addEventListener('visibilitychange', check);
  host.setInterval(check, CHECK_EVERY_MS);
}
