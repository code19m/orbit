/** Presses this close together are one: a double click must not undo itself. */
const DOUBLE_PRESS_MS = 400;

/**
 * After a key has done something: the rest of that press does nothing. A key that is held down
 * goes on pressing itself, and could then save the form or close the sheet.
 */
export function useUp(key: string): void {
  const next = new AbortController();
  window.addEventListener(
    'keydown',
    (event) => {
      if (event.key !== key) return;
      if (event.repeat) {
        event.preventDefault();
        event.stopImmediatePropagation();
      } else {
        next.abort();
      }
    },
    { capture: true, signal: next.signal },
  );
}

/** For a button that does something else after each press, such as Start and then Stop. */
export function onePress(act: () => void): (event: MouseEvent) => void {
  let last = Number.NEGATIVE_INFINITY;
  return ({ timeStamp, detail }) => {
    const again = timeStamp - last < DOUBLE_PRESS_MS;
    last = timeStamp;
    // A button is clicked again and again while Enter is held down on it. No mouse did this one.
    if (detail === 0) useUp('Enter');
    if (!again) act();
  };
}
