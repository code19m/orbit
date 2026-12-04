// A .tsx test so it runs with Solid's browser build, as the app does (see prefs.test.tsx).
import { createRoot, flush } from 'solid-js';
import { describe, expect, it } from 'vitest';
import { FakeEventSource } from '~/test/fake-events';
import { type ClockHost, createClock, endOfDay, TICK_MS } from './clock';

class FakeHost implements ClockHost {
  readonly document = new FakeEventSource<{ visibilitychange: undefined }>();
  readonly timers = new Map<number, { run: () => void; ms: number }>();
  #next = 1;

  setInterval(run: () => void, ms: number) {
    this.timers.set(this.#next, { run, ms });
    return this.#next++;
  }
  clearInterval(id: number) {
    this.timers.delete(id);
  }
}

describe('endOfDay', () => {
  it('is the next local midnight, also across a month and a year', () => {
    expect(endOfDay(new Date(2026, 11, 5, 0, 0))).toEqual(new Date(2026, 11, 6));
    expect(endOfDay(new Date(2026, 11, 31, 23, 59))).toEqual(new Date(2027, 0, 1));
  });
});

describe('createClock', () => {
  it('moves on every minute and when the page is shown again, and stops with its owner', () => {
    const host = new FakeHost();
    let time = new Date(2026, 11, 5, 9, 0);
    let dispose = () => {};
    const clock = createRoot((done) => {
      dispose = done;
      return createClock(() => time, host);
    });
    const [timer] = [...host.timers.values()];
    expect(timer?.ms).toBe(TICK_MS);

    time = new Date(2026, 11, 5, 9, 1);
    timer?.run();
    flush();
    expect(clock()).toEqual(time);

    // A phone that slept: the interval did not run, the page became visible.
    time = new Date(2026, 11, 6, 7, 30);
    host.document.emit('visibilitychange', undefined);
    flush();
    expect(clock()).toEqual(time);

    dispose();
    expect(host.timers.size).toBe(0);
    expect(host.document.listenerCount).toBe(0);
  });
});
