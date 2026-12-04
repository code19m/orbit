import type { Settings } from '~/domain/settings';

/** The local-storage key index.html reads before the first paint, so a reload never flashes. */
export const THEME_KEY = 'orbit.theme';

/**
 * Shows the theme from Settings. "system" follows the device; light and dark are kept on the
 * device too, for the next start before the account's settings arrive.
 */
export function applyTheme(
  theme: Settings['theme'],
  root: HTMLElement = document.documentElement,
  storage: Pick<Storage, 'setItem' | 'removeItem'> | null = safeStorage(),
): void {
  if (theme === 'system') delete root.dataset.theme;
  else root.dataset.theme = theme;
  try {
    if (theme === 'system') storage?.removeItem(THEME_KEY);
    else storage?.setItem(THEME_KEY, theme);
  } catch {
    // Storage is full or disabled: the theme still applies until the page closes.
  }
}

function safeStorage(): Storage | null {
  try {
    return localStorage;
  } catch {
    // Reading localStorage throws when storage is disabled.
    return null;
  }
}
