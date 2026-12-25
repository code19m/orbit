import type { Ear } from '~/domain/voice';
import { SAMPLE_RATE } from './engine';
import { ListenError, type ListenFailure, MicrophoneError } from './errors';
import type { FromHearer, Heard, Hearing, ToHearer } from './hearing';

export interface ListenOptions {
  /** At least one. The models they name are on this device. */
  readonly ears: readonly Ear[];
  /** The microphone is on. */
  readonly onStart: () => void;
  /** What was said so far, about 25 times a second. */
  readonly onHearing: (hearing: Hearing) => void;
  /** How loud it is, from 0 to 1, and for how many seconds the microphone has been on. */
  readonly onLevel: (level: number, seconds: number) => void;
}

export interface Listening {
  /**
   * All that was said, once it is over: after `finish`, or when the microphone went away. It
   * never settles after `cancel`. Rejects with {@link ListenError}.
   */
  readonly done: Promise<Heard>;
  /** Stops listening. The words that are still being worked out come with `done`. */
  finish(): void;
  /** Stops at once, and forgets what was said. */
  cancel(): void;
}

/** The part of a worker that listening uses. */
export type HearingWorker = Pick<Worker, 'postMessage' | 'terminate' | 'onerror'>;

/** Tests pass fakes. */
export interface ListenerHost {
  createWorker(): HearingWorker;
  openMicrophone(
    onAudio: (pcm: Float32Array<ArrayBuffer>) => void,
    onEnd: () => void,
  ): Promise<() => void>;
}

const browser: ListenerHost = {
  createWorker: () =>
    new Worker(new URL('./hearing.worker.ts', import.meta.url), { type: 'module' }),
  // Loaded when someone first speaks: most visits go without.
  openMicrophone: async (...on) => (await import('./microphone')).openMicrophone(...on),
};

/** People tap Stop a little before the end of their last word. */
const TAIL_MS = 250;
/** How long the models stay in memory after the last listening: one takes 100 to 150 MB. */
const IDLE_MS = 3 * 60_000;
/** Below this, a microphone gives nothing: even a quiet room is louder. */
const SILENCE = 1e-5;

/** The loudness of a chunk: 0 for a quiet room, 1 for a loud voice close by. */
function levelOf(pcm: Float32Array): number {
  const power = pcm.reduce((sum, sample) => sum + sample * sample, 0) / Math.max(1, pcm.length);
  const decibels = 10 * Math.log10(power + Number.EPSILON);
  return Math.min(1, Math.max(0, (decibels + 60) / 45));
}

/** Listens through the microphone. It keeps one worker, which keeps the models it has loaded. */
export interface Listener {
  listen(options: ListenOptions): Listening;
  /** Frees the memory. What is going on fails. */
  stop(): void;
}

export function createListener(host: ListenerHost = browser): Listener {
  let worker: HearingWorker | undefined;
  let idle: ReturnType<typeof setTimeout> | undefined;
  /** What to call when the worker breaks: one for each listening that is not over. */
  const going = new Set<(cause: unknown) => void>();

  /** Ends the worker, and with it every listening. The next one starts a new worker. */
  const stop = (cause?: unknown) => {
    clearTimeout(idle);
    worker?.terminate();
    worker = undefined;
    for (const breaks of going) breaks(cause);
  };
  const employ = (): HearingWorker => {
    clearTimeout(idle);
    if (worker) return worker;
    worker = host.createWorker();
    worker.onerror = (event) => stop(event.message);
    return worker;
  };

  return {
    stop: () => stop(),
    listen({ ears, onStart, onHearing, onLevel }) {
      const { port1: port, port2 } = new MessageChannel();
      const say = (said: ToHearer) =>
        port.postMessage(said, typeof said === 'string' ? [] : [said.buffer]);
      let closeMicrophone: (() => void) | undefined;
      let quiet: number | null = null;
      let samples = 0;
      let loudest = 0;
      let tail: ReturnType<typeof setTimeout> | undefined;
      let state: 'listening' | 'finishing' | 'over' = 'listening';
      /** The microphone stopped working by itself. */
      let gone = false;

      const deafen = () => {
        clearTimeout(tail);
        closeMicrophone?.();
        closeMicrophone = undefined;
      };
      const over = () => {
        if (state === 'over') return false;
        state = 'over';
        deafen();
        say('cancel');
        port.close();
        going.delete(breaks);
        if (going.size === 0 && worker) idle = setTimeout(stop, IDLE_MS);
        return true;
      };
      let resolve: (heard: Heard) => void;
      let reject: (error: ListenError) => void;
      const done = new Promise<Heard>((heard, failed) => {
        resolve = heard;
        reject = failed;
      });
      const fail = (reason: ListenFailure, cause?: unknown) => {
        if (over()) reject(new ListenError(reason, { cause }));
      };
      const breaks = (cause: unknown) => fail('engine', cause);
      going.add(breaks);
      const settle = (heard: Heard) => {
        if (gone && heard.text === '') fail('busy');
        else if (over()) resolve(heard);
      };
      const finish = () => {
        if (state !== 'listening') return;
        if (!closeMicrophone) {
          // It is still opening, so nothing was said.
          settle({ text: '', ear: ears[0] as Ear });
          return;
        }
        if (loudest < SILENCE) {
          fail(gone ? 'busy' : 'silent');
          return;
        }
        state = 'finishing';
        deafen();
        say('finish');
      };

      port.onmessage = ({ data }: MessageEvent<FromHearer>) => {
        if ('failed' in data) {
          stop(data.failed);
        } else if ('heard' in data) {
          settle(data.heard);
        } else if (state === 'listening') {
          quiet = data.hearing.quiet;
          onHearing(data.hearing);
        }
      };
      // The models load while the learner allows the microphone, or already speaks.
      employ().postMessage(ears, [port2]);
      const hear = (pcm: Float32Array<ArrayBuffer>) => {
        samples += pcm.length;
        loudest = pcm.reduce((most, sample) => Math.max(most, Math.abs(sample)), loudest);
        onLevel(levelOf(pcm), samples / SAMPLE_RATE);
        say(pcm);
      };
      const lose = () => {
        gone = true;
        finish();
      };
      host.openMicrophone(hear, lose).then(
        (close) => {
          if (state !== 'listening') {
            close();
            return;
          }
          closeMicrophone = close;
          onStart();
        },
        (error) => fail(error instanceof MicrophoneError ? error.reason : 'failed', error),
      );

      return {
        done,
        finish() {
          // Someone who has fallen silent, or has yet to begin, has no last word on its way.
          if (!closeMicrophone || (quiet !== null && quiet * 1000 >= TAIL_MS)) finish();
          else tail ??= setTimeout(finish, TAIL_MS);
        },
        cancel: () => void over(),
      };
    },
  };
}
