import type { DeviceStore } from '~/platform';
import { isUnavailable, RefusedError } from './errors';

/**
 * What the learner did, on its way to the server (ADR 0020). A save takes a few round trips, so
 * no screen waits for one: an action is kept on this device, sent in the background, and leaves
 * the device once the server has it. Closing the app or losing the connection loses nothing:
 * the next start sends what is left. So does a failure nobody foresaw: only a
 * {@link RefusedError} ends an action.
 *
 * An action can therefore arrive more than once, when only the server's answer was lost or two
 * tabs send it, so whatever sends it must store it once.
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
  /** Whether the server has not taken one of them for a while, however often it was sent. */
  failing: () => boolean;
  /**
   * Keeps an action and sends it. Resolves to true once the server has it, and to false when
   * the server refused it, which `refused` has heard by then. `at` is now unless given.
   */
  add: (action: A, at?: Date) => Promise<boolean>;
  /** Sends what earlier visits, and other tabs, left on this device. */
  resume: () => Promise<void>;
  /** Tries again now, such as when the connection is back. */
  retry: () => void;
  /** Resolves once nothing waits. */
  settled: () => Promise<void>;
  /** Resolves once nothing in this lane waits: to false when the last action was not saved. */
  sent: (lane: string) => Promise<boolean>;
  /** Sends nothing more. What waits stays on the device. */
  stop: () => void;
  /** Sends nothing more, and removes what waits: the learner gave it up. */
  drop: () => Promise<void>;
}

export interface OutboxOptions<A, R> {
  device: DeviceStore;
  /** Whose actions these are. Each account has its own on the device. */
  uid: string;
  /** Checks a stored entry; null when this version of Orbit does not know it. */
  parse: (stored: unknown) => Entry<A> | null;
  /**
   * Actions with the same lane are sent one after another, in the order they were taken; the
   * others do not wait for each other.
   */
  lane: (action: A) => string;
  /**
   * Saves an entry. Rejects with a {@link RefusedError} when it can never be saved. After any
   * other failure, and without an answer in time, the entry is sent again.
   */
  send: (entry: Entry<A>) => Promise<R>;
  /** The server has an entry, which does not wait any more. */
  saved: (entry: Entry<A>, result: R) => void;
  /** The server refused an entry, which does not wait any more. */
  refused: (entry: Entry<A>, error: RefusedError) => void;
  /**
   * {@link Outbox.waiting} or {@link Outbox.failing} has changed, after `saved` or `refused` has
   * heard why.
   */
  changed: () => void;
  now: () => Date;
}

/** Starts the key of every account's entries on the device. */
export const OUTBOX_PREFIX = 'outbox/';

/** Waits before an action that was not saved is sent again; the last one repeats. */
const RETRY_MS = [1_000, 2_000, 5_000, 15_000, 30_000];

/** How long the server may take to save an action before {@link Outbox.failing} says so. */
const LATE_MS = 15_000;

/**
 * How long a try may take. Firestore never answers a transaction whose request for a new
 * sign-in token was lost with the connection, and a request can stay open on a dead network.
 */
const ANSWER_MS = 30_000;

/** `answer`, or a failure when it takes too long. */
function inTime<T>(answer: Promise<T>): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error('No answer in time.')), ANSWER_MS);
  });
  return Promise.race([answer, late]).finally(() => clearTimeout(timer));
}

/** What came of sending an entry. */
type Answer<R> = 'stopped' | { result: R } | { refused: RefusedError };

/** How it goes for an entry on its way, since it was first sent or since {@link Outbox.retry}. */
interface Progress {
  failures: number;
  late: boolean;
  timer: ReturnType<typeof setTimeout>;
}

export function createOutbox<A, R>(options: OutboxOptions<A, R>): Outbox<A> {
  const { device } = options;
  const prefix = `${OUTBOX_PREFIX}${options.uid}/`;
  let waiting: readonly Entry<A>[] = [];
  /** The last entry on its way in each lane. */
  const lanes = new Map<string, { entry: Entry<A>; sent: Promise<boolean> }>();
  /** The ids of the entries this outbox has taken on, sent ones too. */
  const known = new Set<string>();
  const progress = new Map<Entry<A>, Progress>();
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

  const failing = () => [...progress.values()].some(({ late }) => late);

  /** Counts the failures and the time of an entry from now on. */
  const follow = (entry: Entry<A>) => {
    unfollow(entry);
    const timer = setTimeout(() => {
      state.late = true;
      options.changed();
    }, LATE_MS);
    const state: Progress = { failures: 0, late: false, timer };
    progress.set(entry, state);
  };
  const unfollow = (entry: Entry<A>) => {
    clearTimeout(progress.get(entry)?.timer);
    progress.delete(entry);
  };

  /** Sends an entry until the server gives an answer that counts, or the outbox stops. */
  const deliver = async (entry: Entry<A>): Promise<Answer<R>> => {
    if (!stopped) follow(entry);
    while (!stopped) {
      try {
        return { result: await inTime(options.send(entry)) };
      } catch (error) {
        if (stopped) break;
        if (error instanceof RefusedError) return { refused: error };
        if (!isUnavailable(error)) console.error('Orbit:', error);
      }
      // Read only now: a retry during this try began a new count.
      const state = progress.get(entry) as Progress;
      const ms = RETRY_MS[Math.min(state.failures, RETRY_MS.length - 1)] as number;
      state.failures += 1;
      await pause(ms);
    }
    return 'stopped';
  };

  const enqueue = (entry: Entry<A>): Promise<boolean> => {
    known.add(entry.id);
    waiting = [...waiting, entry];
    const lane = options.lane(entry.action);
    const before = lanes.get(lane)?.sent;
    const send = async () => {
      await before;
      const answer = await deliver(entry);
      waiting = waiting.filter((each) => each !== entry);
      unfollow(entry);
      if (lanes.get(lane)?.entry === entry) lanes.delete(lane);
      if (answer === 'stopped') return false;
      const isSaved = 'result' in answer;
      if (isSaved) options.saved(entry, answer.result);
      else options.refused(entry, answer.refused);
      options.changed();
      // Last: what the lines above added is on the device before this leaves it.
      void device.remove(keyOf(entry));
      return isSaved;
    };
    const sent = send();
    lanes.set(lane, { entry, sent });
    options.changed();
    return sent;
  };

  const retry = () => {
    const wasFailing = failing();
    for (const entry of [...progress.keys()]) follow(entry);
    if (wasFailing) options.changed();
    for (const end of [...pauses]) end();
  };

  const stop = () => {
    stopped = true;
    for (const entry of [...progress.keys()]) unfollow(entry);
    for (const end of [...pauses]) end();
  };

  return {
    waiting: () => waiting,
    failing,
    add(action, at = options.now()) {
      const entry = { id: crypto.randomUUID(), at, action };
      void device.write(keyOf(entry), entry);
      return enqueue(entry);
    },
    async resume() {
      const stored = (await device.list(prefix)).flatMap((each) => options.parse(each) ?? []);
      if (stopped) return;
      for (const entry of stored) if (!known.has(entry.id)) void enqueue(entry);
    },
    retry,
    async settled() {
      while (lanes.size > 0) await Promise.all([...lanes.values()].map((last) => last.sent));
    },
    sent: async (lane) => (await lanes.get(lane)?.sent) ?? !stopped,
    stop,
    async drop() {
      stop();
      await device.remove(prefix);
    },
  };
}
