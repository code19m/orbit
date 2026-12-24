import { type Accessor, createSignal, getOwner, onCleanup } from 'solid-js';

/** How often the clock moves on. Due cards are shown by the minute, not the second. */
export const TICK_MS = 60_000;

/** Local midnight at the end of `date`'s day, or of the day that many days later. */
export function endOfDay(date: Date, daysLater = 0): Date {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() + 1 + daysLater);
}

/** The parts of `window` the clock uses. Tests pass a fake. */
export interface ClockHost {
  setInterval(run: () => void, ms: number): number;
  clearInterval(id: number): void;
  document: {
    addEventListener(type: 'visibilitychange', listener: () => void): void;
    removeEventListener(type: 'visibilitychange', listener: () => void): void;
  };
}

/**
 * The time, updated every minute and when the page becomes visible again: a phone that slept
 * may have skipped many ticks, and the day may have changed.
 */
export function createClock(now: () => Date, host: ClockHost = window): Accessor<Date> {
  const [time, setTime] = createSignal(now());
  const tick = () => setTime(now());
  const id = host.setInterval(tick, TICK_MS);
  host.document.addEventListener('visibilitychange', tick);
  if (getOwner()) {
    onCleanup(() => {
      host.clearInterval(id);
      host.document.removeEventListener('visibilitychange', tick);
    });
  }
  return time;
}
