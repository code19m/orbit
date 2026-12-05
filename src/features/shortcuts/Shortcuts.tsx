import { useNavigate } from '@solidjs/router';
import { createSignal, onCleanup } from 'solid-js';
import { ownsKeys } from '~/features/common';
import { ShortcutsSheet } from './ShortcutsSheet';

/** How long after G the second key of "G then T" counts. */
const SEQUENCE_MS = 1500;

/** Keys that only change another key; pressing one alone ends nothing. */
const MODIFIERS = new Set(['Shift', 'Control', 'Alt', 'Meta', 'CapsLock']);

/** G then this key goes to the screen. */
const DESTINATIONS: ReadonlyMap<string, string> = new Map([
  ['t', '/'],
  ['i', '/inbox'],
  ['l', '/library'],
  ['s', '/settings'],
]);

/**
 * The letter a key press means. On a non-Latin layout (Cyrillic, for example) it is the
 * letter at the same place on a Latin keyboard, so the shortcuts work without switching.
 */
function letterOf(event: KeyboardEvent): string {
  const key = event.key.toLowerCase();
  if (/^[a-z]$/.test(key) || !/^Key[A-Z]$/.test(event.code)) return key;
  return event.code.slice(3).toLowerCase();
}

export interface ShortcutsProps {
  /** Opens the capture sheet. */
  onCapture: () => void;
}

/**
 * The app-wide keyboard shortcuts (screens.md §10): ⌘K or Ctrl+K and C capture, G then T, I,
 * L or S go to a screen, and ? lists every shortcut. None fires while the learner types or
 * works in a sheet or a menu.
 *
 * Screens have their own shortcuts and skip a key press whose `defaultPrevented` is set. This
 * listener runs first (capture phase) and claims the keys it uses, so the S of "G then S"
 * opens Settings and does not also start a session on Today.
 */
export function Shortcuts(props: ShortcutsProps) {
  const navigate = useNavigate();
  const [help, setHelp] = createSignal(false);
  // Set after G, until the second key or the time runs out.
  let sequence: ReturnType<typeof setTimeout> | undefined;

  const endSequence = () => {
    clearTimeout(sequence);
    sequence = undefined;
  };

  const onKey = (event: KeyboardEvent) => {
    if (event.defaultPrevented || event.repeat || MODIFIERS.has(event.key) || ownsKeys(event)) {
      return;
    }
    const key = letterOf(event);
    const claim = (action: () => void) => {
      event.preventDefault();
      action();
    };

    if (event.metaKey || event.ctrlKey) {
      endSequence();
      if (key === 'k' && !event.altKey && !event.shiftKey) claim(props.onCapture);
      return;
    }
    if (event.altKey) return;

    if (sequence !== undefined) {
      endSequence();
      const to = DESTINATIONS.get(key);
      if (to !== undefined) {
        claim(() => navigate(to));
        return;
      }
    }
    if (key === 'g') {
      sequence = setTimeout(endSequence, SEQUENCE_MS);
    } else if (key === 'c') {
      claim(props.onCapture);
    } else if (key === '?') {
      claim(() => setHelp(true));
    }
  };

  document.addEventListener('keydown', onKey, { capture: true });
  onCleanup(() => {
    document.removeEventListener('keydown', onKey, { capture: true });
    endSequence();
  });

  return <ShortcutsSheet open={help()} onOpenChange={setHelp} />;
}
