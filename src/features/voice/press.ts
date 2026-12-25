/** Presses this close together are one: a double click must not undo itself. */
const DOUBLE_PRESS_MS = 400;

/** For a button that does something else after each press, such as Start and then Stop. */
export function onePress(act: () => void): (event: MouseEvent) => void {
  let last = Number.NEGATIVE_INFINITY;
  return ({ timeStamp }) => {
    const again = timeStamp - last < DOUBLE_PRESS_MS;
    last = timeStamp;
    if (!again) act();
  };
}
