/** The part of `window` that tells of code that did not load. Tests pass a fake. */
export interface CodeWindow {
  addEventListener(
    type: 'vite:preloadError',
    listener: (event: { readonly payload: Error }) => void,
  ): void;
}

/** Failures to load a part of the app. Weak: each goes with the screen that shows it. */
const failures = new WeakSet<object>();

/**
 * Remembers which failures are of code that did not load, for {@link isCodeFailure}. Vite tells
 * of each just before it passes the failure on, in the built app only. Call it once, before
 * anything loads.
 */
export function watchCode(win: CodeWindow = window): void {
  win.addEventListener('vite:preloadError', ({ payload }) => failures.add(payload));
}

/**
 * Whether a screen failed because its code did not load: without a connection, before this
 * device keeps the app; or in a tab that another tab's Reload left on an older version, whose
 * code is gone. Loading that code again may bring the same failure, from the browser's memory
 * or because the code is gone. Loading the app again ({@link reloadApp}) always helps.
 */
export function isCodeFailure(error: unknown): boolean {
  return typeof error === 'object' && error !== null && failures.has(error);
}

/** Loads the app again, at the same address. */
export function reloadApp(): void {
  window.location.reload();
}
