import type { DeviceStore } from '~/platform';
import { isDenied, isTemporary } from './errors';

/**
 * What the learner did, on its way to the server (ADR 0018). A save takes a few round trips, so
 * no screen waits for one: an action is kept on this device, sent in the background, and leaves
 * the device once the server has it. Closing the app or losing the connection loses nothing:
 * the next start sends what is left.
 *
 * An action can therefore arrive twice, when only the server's answer was lost, so whatever
 * sends it must store it once.
 */

/** An action, with the time the learner took it. */
export interface Entry<A> {
  id: string;
  at: Date;
  action: A;
}

export interface Outbox<A> {
  /** The actions the server does not have yet, oldest first. */
  waiting: () => readonly Entry<A>[];
  /**
   * Keeps an action and sends it. Resolves to true once the server has it, and to false when
   * the server refused it, which `refused` has heard by then. `at` is now unless given.
   */
  add: (action: A, at?: Date) => Promise<boolean>;
  /** Sends what earlier visits left on this device. */
  resume: () => Promise<void>;
  /** Tries again now, such as when the connection is back. */
  retry: () => void;
  /** Resolves once nothing waits. */
  settled: () => Promise<void>;
  /** Sends nothing more. What waits stays on the device. */
  stop: () => void;
}

export interface OutboxOptions<A> {
  device: DeviceStore;
  /** Starts the key of each of this outbox's entries on the device. */
  prefix: string;
  /** Checks a stored entry; null when this version of Orbit does not know it. */
  parse: (stored: unknown) => Entry<A> | null;
  /**
   * What an action must follow. Actions that share a lane are sent one after another, in the
   * order they were taken; the others do not wait for each other.
   */
  lanes: (action: A) => readonly string[];
  /** Saves an entry. `again` is true when an earlier try may have been stored already. */
  send: (entry: Entry<A>, again: boolean) => Promise<void>;
  /** The server has an entry, which does not wait any more. */
  saved: (entry: Entry<A>) => void;
  /** The server refused an entry, which does not wait any more. */
  refused: (entry: Entry<A>, error: unknown) => void;
  /** {@link Outbox.waiting} has changed, after `saved` or `refused` has heard why. */
  changed: () => void;
  now: () => Date;
}

/** Waits before a save that did not reach the server is sent again; the last one repeats. */
const RETRY_MS = [1_000, 2_000, 5_000, 15_000, 30_000];

/**
 * How often a save is sent again when the rules refuse it. They also do that for a moment while
 * App Check has no valid token, so the first refusals may not be the last word.
 */
const DENIED_TRIES = 3;

/** What came of sending an entry. */
type Answer = 'saved' | 'stopped' | { refused: unknown };

export function createOutbox<A>(options: OutboxOptions<A>): Outbox<A> {
  const { device, prefix } = options;
  let waiting: readonly Entry<A>[] = [];
  /** The last entry on its way in each lane. */
  const lanes = new Map<string, { entry: Entry<A>; sent: Promise<boolean> }>();
  /** The ids of the entries this outbox has taken on, sent ones too. */
  const known = new Set<string>();
  /** Ends the wait of each entry that waits for its next try. */
  const pauses = new Set<() => void>();
  let stopped = false;

  // The keys sort by time, so a later visit sends the entries in the order they were made.
  const keyOf = (entry: Entry<A>) => `${prefix}${entry.at.toISOString()}/${entry.id}`;

  const pause = (ms: number) =>
    new Promise<void>((done) => {
      const end = () => {
        clearTimeout(timer);
        pauses.delete(end);
        done();
      };
      const timer = setTimeout(end, ms);
      pauses.add(end);
    });

  /** Sends an entry until the server gives an answer that counts, or the outbox stops. */
  const deliver = async (entry: Entry<A>, resumed: boolean): Promise<Answer> => {
    for (let tries = 0; !stopped; tries += 1) {
      try {
        await options.send(entry, resumed || tries > 0);
        return 'saved';
      } catch (error) {
        const last = !isTemporary(error) && !(isDenied(error) && tries < DENIED_TRIES);
        if (last && !stopped) return { refused: error };
      }
      if (!stopped) await pause(RETRY_MS[Math.min(tries, RETRY_MS.length - 1)] as number);
    }
    return 'stopped';
  };

  const enqueue = (entry: Entry<A>, resumed: boolean): Promise<boolean> => {
    known.add(entry.id);
    waiting = [...waiting, entry];
    const own = options.lanes(entry.action);
    const before = own.flatMap((lane) => lanes.get(lane)?.sent ?? []);
    const send = async () => {
      await Promise.all(before);
      const answer = await deliver(entry, resumed);
      waiting = waiting.filter((each) => each !== entry);
      for (const lane of own) if (lanes.get(lane)?.entry === entry) lanes.delete(lane);
      if (answer === 'stopped') return false;
      if (answer === 'saved') options.saved(entry);
      else options.refused(entry, answer.refused);
      options.changed();
      // Last: what the lines above added is on the device before this leaves it.
      void device.remove(keyOf(entry));
      return answer === 'saved';
    };
    const sent = send();
    for (const lane of own) lanes.set(lane, { entry, sent });
    options.changed();
    return sent;
  };

  return {
    waiting: () => waiting,
    add(action, at = options.now()) {
      const entry = { id: crypto.randomUUID(), at, action };
      void device.write(keyOf(entry), entry);
      return enqueue(entry, false);
    },
    async resume() {
      const stored = (await device.list(prefix)).flatMap((each) => options.parse(each) ?? []);
      for (const entry of stored) if (!known.has(entry.id)) void enqueue(entry, true);
    },
    retry: () => {
      for (const end of [...pauses]) end();
    },
    async settled() {
      while (lanes.size > 0) await Promise.all([...lanes.values()].map((last) => last.sent));
    },
    stop() {
      stopped = true;
      for (const end of [...pauses]) end();
    },
  };
}
