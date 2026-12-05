/**
 * Widgets that use keys themselves (fields, menus, lists), and layers above the screen. A
 * checkbox, radio button or slider is left out: it uses only Space and the arrow keys, so a
 * letter shortcut still works while it has focus.
 */
const OWN_KEYS = [
  'input:not([type="checkbox"]):not([type="radio"]):not([type="range"])',
  'textarea',
  'select',
  '[contenteditable]:not([contenteditable="false"])',
  '[role="dialog"]',
  '[role="alertdialog"]',
  '[role="menu"]',
  '[role="listbox"]',
].join(', ');

/**
 * True when a key press belongs to what has focus: the learner is typing in a field, or works
 * in a menu, a list or an open sheet. Screen shortcuts then stay quiet (screens.md §1, Focus
 * and keyboard).
 */
export function ownsKeys(event: KeyboardEvent): boolean {
  const target = event.target;
  return event.isComposing || (target instanceof Element && target.closest(OWN_KEYS) !== null);
}

/**
 * The letter a key press means, in lower case. On a non-Latin layout (Cyrillic, for example)
 * it is the letter at the same place on a Latin keyboard, so letter shortcuts work without
 * switching the layout (screens.md §10).
 */
export function letterOf(event: KeyboardEvent): string {
  const key = event.key.toLowerCase();
  if (/^[a-z]$/.test(key) || !/^Key[A-Z]$/.test(event.code)) return key;
  return event.code.slice(3).toLowerCase();
}
