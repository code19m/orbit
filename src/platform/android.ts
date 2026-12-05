/** The part of `window` the check reads. Tests pass a fake. */
export interface AndroidWindow {
  readonly navigator: {
    readonly userAgent: string;
    /** User-Agent Client Hints; Chromium browsers only, so not in TypeScript's DOM types. */
    readonly userAgentData?: { readonly platform: string } | undefined;
  };
}

/**
 * Whether the browser runs on Android. Chromium browsers name the platform in
 * `navigator.userAgentData.platform` ("Android", "Windows", "macOS" and so on); a browser
 * without it, or that leaves it empty, still names Android in its user agent string.
 */
export function isAndroid(win: AndroidWindow = window): boolean {
  const platform = win.navigator.userAgentData?.platform;
  if (platform) return platform === 'Android';
  return /\bAndroid\b/.test(win.navigator.userAgent);
}
