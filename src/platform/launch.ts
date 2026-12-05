/** The part of `window` the check reads. Tests pass a fake. */
export interface LaunchWindow {
  matchMedia(query: string): { readonly matches: boolean };
  readonly document: { readonly referrer: string };
}

/**
 * The display modes of the installed app. The manifest asks for `standalone`, and a browser that
 * cannot show it falls back to `minimal-ui` (vite.config.ts). `fullscreen` is left out: a
 * browser tab that the learner made full screen matches it too.
 */
const APP_DISPLAY_MODES = ['standalone', 'minimal-ui'] as const;

/**
 * Whether the page runs as the installed app, opened with no page named as its referrer, as a
 * share opens it. A link can open it so too: on a laptop, Chrome opens links to an installed
 * app in the app, and a site can send no referrer; on Android, a link tapped in another app can
 * open the installed app. So this is a sign, not proof (architecture.md §6, Share target).
 */
export function isDirectAppLaunch(win: LaunchWindow = window): boolean {
  return (
    win.document.referrer === '' &&
    APP_DISPLAY_MODES.some((mode) => win.matchMedia(`(display-mode: ${mode})`).matches)
  );
}
