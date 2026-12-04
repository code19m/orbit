/** The longest clip a learner can record (ADR 0012). */
export const MAX_RECORDING_MS = 60_000;

const TICK_MS = 1000;

/** In order of preference: Opus in WebM (Chrome, Firefox), then MP4 (Safari's AAC), then any WebM. */
const MIME_TYPES = ['audio/webm;codecs=opus', 'audio/mp4', 'audio/webm'] as const;

/** Why recording could not start or went wrong, so the UI can say what to do next. */
export type RecordingFailure = 'denied' | 'no-microphone' | 'failed';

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
  readonly durationMs: number;
}

export interface Recording {
  /**
   * Settles once: with the clip after `stop()` or when the time limit is reached, or with a
   * RecordingError. After `cancel()` it never settles, because the caller asked for nothing.
   */
  readonly done: Promise<Clip>;
  /** Ends the recording. Resolves with the same clip as `done`. */
  stop(): Promise<Clip>;
  /** Ends the recording and drops the audio. */
  cancel(): void;
}

export interface RecordOptions {
  readonly maxMs?: number;
  /** Called about once a second with the time recorded so far, for a visible timer. */
  readonly onTick?: (elapsedMs: number) => void;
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
 * Asks for the microphone and starts recording. Rejects with a RecordingError when the
 * microphone cannot be opened. The microphone is turned off whenever the recording ends, however
 * it ends, so the browser's recording indicator goes away.
 *
 * If the caller no longer wants the recording when this resolves (for example, the screen closed
 * during the permission prompt), it must call `cancel()` to turn the microphone off.
 */
export async function startRecording(
  options: RecordOptions = {},
  host: RecorderHost = browserRecorder(),
): Promise<Recording> {
  const { maxMs = MAX_RECORDING_MS, onTick } = options;

  let microphone: Microphone;
  try {
    microphone = await host.openMicrophone();
  } catch (error) {
    throw toRecordingError(error);
  }
  const turnOff = () => {
    for (const track of microphone.tracks) track.stop();
  };

  const mimeType = pickMimeType((type) => host.isTypeSupported(type));
  let recorder: MediaRecorderLike;
  try {
    recorder = microphone.record(mimeType ? { mimeType } : {});
  } catch (error) {
    turnOff();
    throw new RecordingError('failed', { cause: error });
  }

  const done = deferred<Clip>();
  // The caller may not read `done` until it calls stop(); an error before then is not unhandled.
  done.promise.catch(() => {});

  const chunks: Blob[] = [];
  let phase: 'recording' | 'stopping' | 'over' = 'recording';
  let startedAt = 0;
  let limit: ReturnType<typeof setTimeout> | undefined;
  let ticker: ReturnType<typeof setInterval> | undefined;
  const elapsed = () => Math.round(host.now() - startedAt);

  const end = () => {
    phase = 'over';
    clearTimeout(limit);
    clearInterval(ticker);
    if (recorder.state !== 'inactive') recorder.stop();
    turnOff();
  };

  const requestStop = () => {
    if (phase !== 'recording') return;
    phase = 'stopping';
    clearTimeout(limit);
    clearInterval(ticker);
    // The recorder may have stopped itself (the microphone was unplugged); its `stop` event is due.
    if (recorder.state !== 'inactive') recorder.stop();
  };

  recorder.addEventListener('dataavailable', ({ data }) => {
    if (data.size > 0) chunks.push(data);
  });
  recorder.addEventListener('stop', () => {
    if (phase === 'over') return;
    const durationMs = elapsed();
    end();
    const blob = new Blob(chunks, { type: recorder.mimeType || mimeType });
    done.resolve({ blob, mimeType: withoutParameters(blob.type), durationMs });
  });
  recorder.addEventListener('error', ({ error }) => {
    if (phase === 'over') return;
    end();
    done.reject(new RecordingError('failed', { cause: error }));
  });

  try {
    recorder.start();
  } catch (error) {
    turnOff();
    throw new RecordingError('failed', { cause: error });
  }
  startedAt = host.now();
  // The limit is set before the ticker, so at maxMs the recording ends before a last tick.
  limit = setTimeout(requestStop, maxMs);
  if (onTick) ticker = setInterval(() => onTick(elapsed()), TICK_MS);

  return {
    done: done.promise,
    stop() {
      requestStop();
      return done.promise;
    },
    cancel() {
      if (phase === 'over') return;
      end();
      chunks.length = 0;
    },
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
