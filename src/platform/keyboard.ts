/** The part of `window` the check reads. Tests pass a fake. */
export interface KeyboardWindow {
  readonly navigator: {
    readonly userAgent: string;
    /** User-Agent Client Hints; Chromium browsers only, so not in TypeScript's DOM types. */
    readonly userAgentData?: { readonly platform: string } | undefined;
  };
}

/**
 * The key that starts a command shortcut, as it is printed on the keyboard: ⌘ on Apple devices,
 * Ctrl on others. Orbit's shortcuts work with either; this one is shown.
 */
export function commandKey(win: KeyboardWindow = window): '⌘' | 'Ctrl' {
  const platform = win.navigator.userAgentData?.platform;
  const apple = platform
    ? platform === 'macOS'
    : /\b(?:Macintosh|iPhone|iPad)\b/.test(win.navigator.userAgent);
  return apple ? '⌘' : 'Ctrl';
}
