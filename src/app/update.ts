import { type Accessor, createSignal } from 'solid-js';

/** A new version of the app, waiting in the service worker (ADR 0008). */
export interface UpdateState {
  ready: Accessor<boolean>;
  /** Switches to the new version and reloads this tab. */
  apply: () => void;
}

/** The part of vite-plugin-pwa's `registerSW` options this module uses. */
export interface RegisterOptions {
  immediate: boolean;
  /** A new version is installed and waits. */
  onNeedRefresh: () => void;
  /** The new version now controls this tab, from this tab's Reload or another tab's. */
  onNeedReload: () => void;
}

/** Registers the service worker; the result asks the waiting version to take over. */
export type RegisterSW = (options: RegisterOptions) => () => Promise<void>;

/**
 * Update handling for one tab. The worker is in "prompt" mode, so a new version never
 * reloads a page by itself: the app shows a banner, and Reload switches to it.
 *
 * Every open tab is told when the new version takes over. Only the tab whose Reload was
 * pressed reloads at once; the others keep their banner, so a practice session or an
 * unsaved edit in another tab is never cut short.
 */
export function createUpdate(register: RegisterSW, reload: () => void): UpdateState {
  const [ready, setReady] = createSignal(false);
  let applying = false;
  let switched = false;

  const takeOver = register({
    immediate: true,
    onNeedRefresh: () => setReady(true),
    onNeedReload: () => {
      switched = true;
      if (applying) reload();
      else setReady(true);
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
      void takeOver();
    },
  };
}
