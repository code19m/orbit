/** The longest clip a learner can record (ADR 0012). */
export const MAX_RECORDING_MS = 60_000;

const TICK_MS = 1000;

/**
 * In order of preference: Opus in WebM (Chrome, Firefox, and Safari 18.4 or later), then MP4
 * (AAC in Safari 14.1 to 18.3), then any WebM.
 */
const MIME_TYPES = ['audio/webm;codecs=opus', 'audio/mp4', 'audio/webm'] as const;

/**
 * Why recording could not start or did not give a clip, so the UI can say what to do next.
 * `canceled` means the caller ended it with `cancel()` or its abort signal.
 */
export type RecordingFailure = 'denied' | 'no-microphone' | 'failed' | 'canceled';

export class RecordingError extends Error {
  override readonly name = 'RecordingError';
  readonly reason: RecordingFailure;

  constructor(reason: RecordingFailure, options?: { readonly cause?: unknown }) {
    super(`Recording failed: ${reason}`, options);
    this.reason = reason;
  }
}

export interface Clip {
  readonly blob: Blob;
  /** The container type without parameters, such as `audio/webm`; empty if the browser gave none. */
  readonly mimeType: string;
  /** From the start until stopping was asked for, or until the browser stopped; at most `maxMs`. */
  readonly durationMs: number;
}

export interface Recording {
  /**
   * Settles once: with the clip after `stop()`, at the time limit or when the browser stops by
   * itself; otherwise with a RecordingError, whose reason is `canceled` after `cancel()`. A
   * rejection that nobody reads is not reported as unhandled.
   */
  readonly done: Promise<Clip>;
  /**
   * Ends the recording and settles like `done`: with the clip, or with `canceled` when `cancel()`
   * runs before the browser hands over the audio.
   */
  stop(): Promise<Clip>;
  /** Ends the recording, drops the audio and rejects `done` with `canceled`. */
  cancel(): void;
}

export interface RecordOptions {
  readonly maxMs?: number;
  /** Called about once a second with the time recorded so far, for a visible timer. */
  readonly onTick?: (elapsedMs: number) => void;
  /**
   * Aborting it works like `cancel()`. If it aborts during the permission prompt, the start
   * rejects with `canceled` at once and the microphone is turned off as soon as it opens. If it
   * has already aborted, the microphone is not opened.
   */
  readonly signal?: AbortSignal;
}

/** The parts of `MediaRecorder` that recording uses. */
export interface MediaRecorderLike {
  readonly mimeType: string;
  readonly state: RecordingState;
  start(): void;
  stop(): void;
  addEventListener(type: 'dataavailable', listener: (event: { readonly data: Blob }) => void): void;
  addEventListener(type: 'stop', listener: () => void): void;
  addEventListener(type: 'error', listener: (event: { readonly error: unknown }) => void): void;
}

/** An open microphone: its tracks, which must be stopped to turn it off, and a way to record it. */
export interface Microphone {
  readonly tracks: readonly { stop(): void }[];
  record(options: MediaRecorderOptions): MediaRecorderLike;
}

/** What recording needs from the browser. Tests pass a fake. */
export interface RecorderHost {
  openMicrophone(): Promise<Microphone>;
  isTypeSupported(mimeType: string): boolean;
  now(): number;
}

/** False in browsers without MediaRecorder, and on plain http, where `mediaDevices` is missing. */
export function isRecordingSupported(
  scope: {
    readonly MediaRecorder?: unknown;
    readonly navigator?: { readonly mediaDevices?: { readonly getUserMedia?: unknown } };
  } = globalThis,
): boolean {
  return (
    typeof scope.MediaRecorder === 'function' &&
    typeof scope.navigator?.mediaDevices?.getUserMedia === 'function'
  );
}

/** The first preferred type the browser can record, or `''` to let the browser choose. */
export function pickMimeType(
  isTypeSupported: (mimeType: string) => boolean = (type) => MediaRecorder.isTypeSupported(type),
): string {
  return MIME_TYPES.find((type) => isTypeSupported(type)) ?? '';
}

/**
 * Asks for the microphone and starts recording. Rejects with a RecordingError when recording
 * cannot start, with reason `canceled` when `options.signal` aborts first. The microphone is
 * turned off whenever the recording ends, however it ends, so the browser's recording indicator
 * goes away.
 *
 * If the caller no longer wants the recording (for example, the screen closed during the
 * permission prompt), it aborts the signal or calls `cancel()` to turn the microphone off.
 */
export async function startRecording(
  options: RecordOptions = {},
  host: RecorderHost = browserRecorder(),
): Promise<Recording> {
  const { maxMs = MAX_RECORDING_MS, onTick, signal } = options;
  if (signal?.aborted) throw new RecordingError('canceled');

  let mimeType: string;
  try {
    // Chosen before the microphone opens, so an error here cannot leave it on.
    mimeType = pickMimeType((type) => host.isTypeSupported(type));
  } catch (error) {
    throw new RecordingError('failed', { cause: error });
  }

  const microphone = await openMicrophone(host, signal);
  // The signal can also abort between the microphone opening and this line.
  if (signal?.aborted) {
    turnOff(microphone);
    throw new RecordingError('canceled');
  }

  const done = deferred<Clip>();
  // The caller may not read `done` until it calls stop(); an error before then is not unhandled.
  done.promise.catch(() => {});

  const chunks: Blob[] = [];
  let phase: 'recording' | 'stopping' | 'over' = 'recording';
  let recorder: MediaRecorderLike | undefined;
  let startedAt = 0;
  let stopAskedAt: number | undefined;
  let limit: ReturnType<typeof setTimeout> | undefined;
  let ticker: ReturnType<typeof setInterval> | undefined;
  const elapsed = () => Math.round(host.now() - startedAt);

  /** Turns everything off. Safe at any point, also before the recorder exists. */
  const end = () => {
    phase = 'over';
    clearTimeout(limit);
    clearInterval(ticker);
    signal?.removeEventListener('abort', cancel);
    if (recorder && recorder.state !== 'inactive') recorder.stop();
    turnOff(microphone);
  };

  const requestStop = () => {
    if (phase !== 'recording' || !recorder) return;
    phase = 'stopping';
    // The encoder hands over the audio a little later; the clip is as long as the learner spoke.
    stopAskedAt = host.now();
    clearTimeout(limit);
    clearInterval(ticker);
    // The recorder may have stopped itself (the microphone was unplugged); its `stop` event is due.
    if (recorder.state !== 'inactive') recorder.stop();
  };

  const cancel = () => {
    if (phase === 'over') return;
    end();
    chunks.length = 0;
    done.reject(new RecordingError('canceled'));
  };

  try {
    const active = microphone.record(mimeType ? { mimeType } : {});
    recorder = active;
    active.addEventListener('dataavailable', ({ data }) => {
      // After cancel() the browser still hands over the last piece; it is dropped like the rest.
      if (phase !== 'over' && data.size > 0) chunks.push(data);
    });
    active.addEventListener('stop', () => {
      if (phase === 'over') return;
      const stoppedAt = stopAskedAt ?? host.now();
      const durationMs = Math.min(Math.round(stoppedAt - startedAt), maxMs);
      end();
      // The spec resets `mimeType` to the requested type at stop, which can be empty, so the
      // audio's own type comes first.
      const blob = new Blob(chunks, { type: chunks[0]?.type || active.mimeType || mimeType });
      done.resolve({ blob, mimeType: withoutParameters(blob.type), durationMs });
    });
    active.addEventListener('error', ({ error }) => {
      if (phase === 'over') return;
      end();
      done.reject(new RecordingError('failed', { cause: error }));
    });

    active.start();
    startedAt = host.now();
    // The limit is set before the ticker, so at maxMs the recording ends before a last tick.
    limit = setTimeout(requestStop, maxMs);
    if (onTick) ticker = setInterval(() => onTick(elapsed()), TICK_MS);
    signal?.addEventListener('abort', cancel, { once: true });
  } catch (error) {
    end();
    throw new RecordingError('failed', { cause: error });
  }

  return {
    done: done.promise,
    stop() {
      requestStop();
      return done.promise;
    },
    cancel,
  };
}

/** Base64 without the `data:` prefix, as Gemini takes inline audio. */
export async function blobToBase64(blob: Blob): Promise<string> {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  // Chunks keep each String.fromCharCode call under the engine's argument limit.
  const CHUNK = 0x8000;
  let binary = '';
  for (let i = 0; i < bytes.length; i += CHUNK) {
    binary += String.fromCharCode(...bytes.subarray(i, i + CHUNK));
  }
  return btoa(binary);
}

function browserRecorder(): RecorderHost {
  return {
    async openMicrophone() {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      return {
        tracks: stream.getTracks(),
        record: (recorderOptions) => new MediaRecorder(stream, recorderOptions),
      };
    },
    isTypeSupported: (type) => MediaRecorder.isTypeSupported(type),
    now: () => performance.now(),
  };
}

/**
 * Opens the microphone. If the signal aborts first, for example during the permission prompt,
 * rejects with `canceled` at once and turns the microphone off as soon as it opens.
 */
function openMicrophone(host: RecorderHost, signal: AbortSignal | undefined): Promise<Microphone> {
  return new Promise((resolve, reject) => {
    const onAbort = () => reject(new RecordingError('canceled'));
    signal?.addEventListener('abort', onAbort, { once: true });
    host.openMicrophone().then(
      (microphone) => {
        signal?.removeEventListener('abort', onAbort);
        if (signal?.aborted) turnOff(microphone);
        else resolve(microphone);
      },
      (error: unknown) => {
        signal?.removeEventListener('abort', onAbort);
        reject(toRecordingError(error));
      },
    );
  });
}

function turnOff(microphone: Microphone): void {
  for (const track of microphone.tracks) track.stop();
}

/** Maps getUserMedia errors by name only, so error objects that are not Error instances work too. */
function toRecordingError(error: unknown): RecordingError {
  const name = typeof error === 'object' && error !== null && 'name' in error ? error.name : '';
  switch (name) {
    case 'NotAllowedError':
    case 'SecurityError':
      return new RecordingError('denied', { cause: error });
    case 'NotFoundError':
    case 'OverconstrainedError':
      return new RecordingError('no-microphone', { cause: error });
    default:
      return new RecordingError('failed', { cause: error });
  }
}

function withoutParameters(mimeType: string): string {
  const [base = ''] = mimeType.split(';');
  return base.trim();
}

function deferred<T>() {
  let resolve: (value: T) => void = () => {};
  let reject: (reason: unknown) => void = () => {};
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}
