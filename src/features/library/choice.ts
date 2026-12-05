import { type Accessor, createMemo, createSignal } from 'solid-js';

export interface Choice<T> {
  /** The value to show: the learner's latest choice while it is saved, else the stored one. */
  value: Accessor<T>;
  /** True while a write runs. */
  saving: Accessor<boolean>;
  /**
   * Shows `value` at once and saves it. Resolves true once it, or a later choice, is saved;
   * false when a write failed.
   */
  choose(value: T): Promise<boolean>;
}

export interface ChoiceOptions<T> {
  /** The value as stored, from the item's listener. */
  stored: () => T;
  /** The item as last reported; each snapshot is a new object. */
  snapshot: () => object;
  write: (value: T) => Promise<void>;
  /** A write failed: the stored value shows again, and the learner is told. */
  onError: (error: unknown) => void;
}

/**
 * A setting of a Library item that saves at once (level, topics, archived). Writes go one at a
 * time; a choice made while one runs is saved next, and choices in between are skipped, so
 * quick changes end with the last one stored.
 *
 * The item changes in a transaction, which updates the item's listener only once the server
 * has the change, and Firestore does not order that update against the write's promise: either
 * may come first. So the choice shows while the writes run, and after that until the listener
 * reports a snapshot other than the one on screen when they ended. When the update came first,
 * the snapshot on screen already holds the write, and the next one is a later change.
 */
export function createChoice<T>(options: ChoiceOptions<T>): Choice<T> {
  const [chosen, setChosen] = createSignal<{ value: T } | null>(null);
  const [saving, setSaving] = createSignal(false);
  // The snapshot on screen when the last writes ended; any other one holds them, or newer.
  const [before, setBefore] = createSignal<object | null>(null);
  // Read by the loop: a signal shows a new value only after the next flush.
  let next: { value: T } | null = null;
  let running = false;
  let waiting: ((saved: boolean) => void)[] = [];

  const run = async () => {
    running = true;
    setSaving(true);
    let saved = true;
    while (next !== null) {
      const { value } = next;
      next = null;
      try {
        await options.write(value);
      } catch (error) {
        // A choice made meanwhile is dropped too: the stored value shows again.
        next = null;
        saved = false;
        setChosen(null);
        options.onError(error);
      }
    }
    running = false;
    setSaving(false);
    setBefore(options.snapshot());
    const done = waiting;
    waiting = [];
    for (const resolve of done) resolve(saved);
  };

  return {
    value: createMemo(() => {
      const choice = chosen();
      const stale = !saving() && options.snapshot() !== before();
      return choice === null || stale ? options.stored() : choice.value;
    }),
    saving,
    choose(value) {
      setChosen({ value });
      next = { value };
      const saved = new Promise<boolean>((resolve) => waiting.push(resolve));
      if (!running) void run();
      return saved;
    },
  };
}
