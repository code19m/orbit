/** Widgets that use keys themselves (fields, menus, lists), and layers above the screen. */
const OWN_KEYS = [
  'input',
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
