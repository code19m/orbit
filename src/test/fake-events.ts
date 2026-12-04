/**
 * A minimal event source for fakes of browser objects (window, speechSynthesis, MediaRecorder).
 * It keeps its listeners visible, so a test can fire events and check that cleanup removed them.
 * `Events` maps each event type to the event object its listeners receive.
 */
export class FakeEventSource<Events extends object> {
  readonly #listeners = new Map<keyof Events, Set<(event: never) => void>>();

  addEventListener<K extends keyof Events>(type: K, listener: (event: Events[K]) => void): void {
    const set = this.#listeners.get(type) ?? new Set();
    set.add(listener);
    this.#listeners.set(type, set);
  }

  removeEventListener<K extends keyof Events>(type: K, listener: (event: Events[K]) => void): void {
    this.#listeners.get(type)?.delete(listener);
  }

  emit<K extends keyof Events>(type: K, event: Events[K]): void {
    for (const listener of this.#listeners.get(type) ?? []) {
      // Listeners are stored per type, so this one was added for `type` and takes Events[K].
      (listener as (event: Events[K]) => void)(event);
    }
  }

  /** How many listeners are still attached, across all event types. */
  get listenerCount(): number {
    let count = 0;
    for (const set of this.#listeners.values()) count += set.size;
    return count;
  }
}
