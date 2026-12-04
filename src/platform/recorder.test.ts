import { Buffer } from 'node:buffer';
import { setFlagsFromString } from 'node:v8';
import { runInNewContext } from 'node:vm';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FakeEventSource } from '~/test/fake-events';
import {
  blobToBase64,
  isRecordingSupported,
  MAX_RECORDING_MS,
  type MediaRecorderLike,
  pickMimeType,
  type RecorderHost,
  type Recording,
  RecordingError,
  startRecording,
} from './recorder';

const OPUS = 'audio/webm;codecs=opus';
const AUDIO = new Blob(['opus frames'], { type: OPUS });
/** How long the fake takes to hand over the audio after it stops, like a real encoder. */
const ENCODER_DELAY_MS = 250;
const FAILURE = new DOMException('Not supported.', 'NotSupportedError');

class FakeRecorder
  extends FakeEventSource<{
    dataavailable: { data: Blob };
    stop: undefined;
    error: { error: unknown };
  }>
  implements MediaRecorderLike
{
  state: RecordingState = 'inactive';

  constructor(
    readonly mimeType: string,
    private readonly audio: Blob,
    private readonly startError?: unknown,
  ) {
    super();
  }

  start() {
    if (this.startError) throw this.startError;
    this.state = 'recording';
  }

  /** As the spec says and all three engines do, stopping when not recording does nothing. */
  stop() {
    if (this.state === 'inactive') return;
    this.state = 'inactive';
    this.handOver();
  }

  /** What the browser does when the microphone goes away, for example when it is unplugged. */
  endByItself() {
    this.state = 'inactive';
    this.handOver();
  }

  /** The audio and the `stop` event come a little later, as from a real encoder. */
  private handOver() {
    setTimeout(() => {
      this.emit('dataavailable', { data: this.audio });
      this.emit('stop', undefined);
    }, ENCODER_DELAY_MS);
  }
}

class FakeTrack {
  stopped = false;
  stop() {
    this.stopped = true;
  }
}

interface FakeBrowser {
  /** The types `isTypeSupported` accepts. */
  readonly supported?: readonly string[];
  /** What `MediaRecorder.mimeType` reports when recording ends. */
  readonly recorderType?: string;
  /** The audio the recorder hands over. */
  readonly audio?: Blob;
  /** A step that throws FAILURE. */
  readonly failAt?: 'isTypeSupported' | 'record' | 'start';
  /** The permission prompt: the microphone opens when it resolves. */
  readonly prompt?: Promise<void>;
}

function setup(browser: FakeBrowser = {}) {
  const { supported = [OPUS, 'audio/webm'], recorderType = OPUS, audio = AUDIO } = browser;
  const track = new FakeTrack();
  const requested: MediaRecorderOptions[] = [];
  let opens = 0;
  let recorder: FakeRecorder | undefined;
  const host: RecorderHost = {
    openMicrophone: async () => {
      await browser.prompt;
      opens += 1;
      return {
        tracks: [track],
        record(options) {
          if (browser.failAt === 'record') throw FAILURE;
          requested.push(options);
          recorder = new FakeRecorder(
            recorderType,
            audio,
            browser.failAt === 'start' ? FAILURE : undefined,
          );
          return recorder;
        },
      };
    },
    isTypeSupported: (type) => {
      if (browser.failAt === 'isTypeSupported') throw FAILURE;
      return supported.includes(type);
    },
    now: () => Date.now(),
  };
  return {
    host,
    requested,
    opens: () => opens,
    /** True while the microphone is open, so the browser shows its recording indicator. */
    micOn: () => opens > 0 && !track.stopped,
    recorder: () => {
      if (!recorder) throw new Error('No recorder was created.');
      return recorder;
    },
  };
}

/** A permission prompt that the test answers. */
function permissionPrompt() {
  let allow = () => {};
  const prompt = new Promise<void>((resolve) => {
    allow = resolve;
  });
  return { prompt, allow };
}

describe('pickMimeType', () => {
  it.each([
    {
      browser: 'Chrome, Firefox and Safari 18.4 or later',
      supported: ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4'],
      want: 'audio/webm;codecs=opus',
    },
    { browser: 'Safari 14.1 to 18.3', supported: ['audio/mp4'], want: 'audio/mp4' },
    { browser: 'a browser with plain WebM only', supported: ['audio/webm'], want: 'audio/webm' },
    { browser: 'a browser that lists none', supported: [], want: '' },
  ])('chooses for $browser', ({ supported, want }) => {
    expect(pickMimeType((type) => supported.includes(type))).toBe(want);
  });
});

describe('isRecordingSupported', () => {
  const getUserMedia = async () => {};
  it.each([
    {
      when: 'MediaRecorder and getUserMedia exist',
      scope: { MediaRecorder: class {}, navigator: { mediaDevices: { getUserMedia } } },
      want: true,
    },
    {
      when: 'the page is not secure, so mediaDevices is missing',
      scope: { MediaRecorder: class {}, navigator: {} },
      want: false,
    },
    {
      when: 'MediaRecorder is missing',
      scope: { navigator: { mediaDevices: { getUserMedia } } },
      want: false,
    },
  ])('is $want when $when', ({ scope, want }) => {
    expect(isRecordingSupported(scope)).toBe(want);
  });
});

describe('startRecording', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('stop() resolves with the clip, timed to the stop, and turns the microphone off', async () => {
    const { host, micOn, requested } = setup();
    const recording = await startRecording({}, host);
    expect(requested).toEqual([{ mimeType: OPUS }]);
    expect(micOn()).toBe(true);

    vi.advanceTimersByTime(2500);
    const stopping = recording.stop();
    await vi.advanceTimersByTimeAsync(ENCODER_DELAY_MS);
    const clip = await stopping;

    expect(clip).toEqual({ blob: expect.any(Blob), mimeType: 'audio/webm', durationMs: 2500 });
    expect(await clip.blob.text()).toBe('opus frames');
    expect(micOn()).toBe(false);
    await expect(recording.done).resolves.toBe(clip);
  });

  it.each([
    { limit: 3000, options: { maxMs: 3000 } },
    // ADR 0012: clips are at most 60 seconds.
    { limit: 60_000, options: {} },
  ])(
    'stops by itself at $limit ms and reports the time each second',
    async ({ limit, options }) => {
      const { host, micOn } = setup();
      const ticks: number[] = [];
      const recording = await startRecording({ ...options, onTick: (ms) => ticks.push(ms) }, host);

      await vi.advanceTimersByTimeAsync(limit - 1);
      expect(micOn()).toBe(true);
      await vi.advanceTimersByTimeAsync(1 + ENCODER_DELAY_MS);

      // Timed to the limit, not to when the encoder hands over the audio.
      await expect(recording.done).resolves.toMatchObject({ durationMs: limit });
      expect(micOn()).toBe(false);
      expect(ticks).toEqual(Array.from({ length: limit / 1000 - 1 }, (_, i) => (i + 1) * 1000));
    },
  );

  it('resolves done with the clip when the browser stops recording by itself', async () => {
    const { host, micOn, recorder } = setup();
    const recording = await startRecording({}, host);

    vi.advanceTimersByTime(1500);
    recorder().endByItself();
    await vi.advanceTimersByTimeAsync(ENCODER_DELAY_MS);

    const clip = await recording.done;
    expect(await clip.blob.text()).toBe('opus frames');
    expect(micOn()).toBe(false);
  });

  it.each([
    {
      when: 'the recorder reports another type than asked for',
      supported: ['audio/webm'],
      recorderType: 'audio/mp4',
      audioType: '',
      want: 'audio/mp4',
    },
    {
      // The spec resets mimeType to the requested type at stop, and Firefox does; here that is ''.
      when: 'no listed type is supported and the recorder resets its type at stop',
      supported: [],
      recorderType: '',
      audioType: 'audio/ogg; codecs=opus',
      want: 'audio/ogg',
    },
    {
      when: 'only the requested type is known',
      supported: ['audio/webm'],
      recorderType: '',
      audioType: '',
      want: 'audio/webm',
    },
  ])('names the clip type when $when', async ({ supported, recorderType, audioType, want }) => {
    const audio = new Blob(['frames'], { type: audioType });
    const { host } = setup({ supported, recorderType, audio });
    const recording = await startRecording({}, host);

    const stopping = recording.stop();
    await vi.advanceTimersByTimeAsync(ENCODER_DELAY_MS);

    await expect(stopping).resolves.toMatchObject({ mimeType: want });
  });

  it.each([
    { how: 'cancel() is called', end: (recording: Recording) => recording.cancel() },
    {
      how: 'the signal aborts',
      end: (_: Recording, controller: AbortController) => controller.abort(),
    },
  ])('rejects with canceled and turns everything off when $how', async ({ end }) => {
    const { host, micOn, recorder } = setup();
    const controller = new AbortController();
    const onTick = vi.fn();
    const recording = await startRecording({ onTick, signal: controller.signal }, host);

    end(recording, controller);
    await vi.advanceTimersByTimeAsync(MAX_RECORDING_MS + ENCODER_DELAY_MS);

    await expect(recording.done).rejects.toMatchObject({ reason: 'canceled' });
    expect(micOn()).toBe(false);
    expect(recorder().state).toBe('inactive');
    expect(onTick).not.toHaveBeenCalled();
  });

  it('settles stop() with canceled when cancel() runs before the audio arrives', async () => {
    const { host, micOn } = setup();
    const recording = await startRecording({}, host);

    const stopping = recording.stop();
    recording.cancel();
    await vi.advanceTimersByTimeAsync(ENCODER_DELAY_MS);

    await expect(stopping).rejects.toMatchObject({ reason: 'canceled' });
    expect(micOn()).toBe(false);
  });

  it('does not open the microphone when the signal has already aborted', async () => {
    const { host, opens } = setup();

    await expect(startRecording({ signal: AbortSignal.abort() }, host)).rejects.toMatchObject({
      reason: 'canceled',
    });
    expect(opens()).toBe(0);
  });

  it('rejects at once when the signal aborts during the permission prompt', async () => {
    const { prompt, allow } = permissionPrompt();
    const { host, opens, micOn } = setup({ prompt });
    const controller = new AbortController();
    const attempt = startRecording({ signal: controller.signal }, host);

    controller.abort();
    await expect(attempt).rejects.toMatchObject({ reason: 'canceled' });

    // The learner allows the microphone after all: it opens and is turned off at once.
    allow();
    await vi.advanceTimersByTimeAsync(0);
    expect(opens()).toBe(1);
    expect(micOn()).toBe(false);
  });

  it.each(['isTypeSupported', 'record', 'start'] as const)(
    'rejects with failed and leaves the microphone off when %s throws',
    async (failAt) => {
      const { host, micOn } = setup({ failAt });

      const attempt = startRecording({}, host);

      await expect(attempt).rejects.toBeInstanceOf(RecordingError);
      await expect(attempt).rejects.toMatchObject({ reason: 'failed', cause: FAILURE });
      expect(micOn()).toBe(false);
    },
  );

  it('rejects done and turns the microphone off when the recorder fails', async () => {
    const { host, micOn, recorder } = setup();
    const recording = await startRecording({}, host);
    const cause = new DOMException('The device was lost.', 'UnknownError');

    recorder().emit('error', { error: cause });

    await expect(recording.done).rejects.toMatchObject({ reason: 'failed', cause });
    expect(micOn()).toBe(false);
  });

  it('does not report an unhandled rejection when it fails before anyone reads done', async () => {
    vi.useRealTimers();
    const unhandled = vi.fn();
    process.on('unhandledRejection', unhandled);
    try {
      const { host, recorder } = setup();
      await startRecording({}, host);

      recorder().emit('error', { error: new DOMException('Lost.', 'UnknownError') });
      await new Promise((resolve) => setTimeout(resolve, 10));

      expect(unhandled).not.toHaveBeenCalled();
    } finally {
      process.off('unhandledRejection', unhandled);
    }
  });

  it('lets go of audio that arrives after cancel()', async () => {
    vi.useRealTimers();
    const { host, recorder } = setup();
    const recording = await startRecording({}, host);

    recording.cancel();
    const late = sendAudio(recorder());
    await new Promise((resolve) => setTimeout(resolve, 0));
    collectGarbage();

    expect(late.deref()).toBeUndefined();
    // The recording, and anything it holds, stays reachable until here.
    recording.cancel();
  });

  it.each([
    { error: new DOMException('Denied.', 'NotAllowedError'), reason: 'denied' },
    { error: new DOMException('Insecure.', 'SecurityError'), reason: 'denied' },
    { error: new DOMException('None.', 'NotFoundError'), reason: 'no-microphone' },
    // Older browsers threw an object here that was not an Error.
    { error: { name: 'OverconstrainedError', constraint: 'deviceId' }, reason: 'no-microphone' },
    { error: new DOMException('In use.', 'NotReadableError'), reason: 'failed' },
  ])(
    'rejects with $reason when opening the microphone throws $error.name',
    async ({ error, reason }) => {
      const host: RecorderHost = { ...setup().host, openMicrophone: () => Promise.reject(error) };

      const attempt = startRecording({}, host);

      await expect(attempt).rejects.toBeInstanceOf(RecordingError);
      await expect(attempt).rejects.toMatchObject({ reason, cause: error });
    },
  );
});

/** Hands the recorder a piece of audio that only the code under test can keep alive. */
function sendAudio(recorder: FakeRecorder): WeakRef<Blob> {
  const audio = new Blob(['late frames']);
  recorder.emit('dataavailable', { data: audio });
  return new WeakRef(audio);
}

/** A full garbage collection, so a WeakRef shows whether anything still holds its target. */
function collectGarbage() {
  setFlagsFromString('--expose-gc');
  const gc: unknown = runInNewContext('gc');
  if (typeof gc !== 'function') throw new Error('Garbage collection is not available.');
  gc();
}

describe('blobToBase64', () => {
  it('encodes every byte value of a large clip, with no data: prefix', async () => {
    // Over 1 MB: without chunking, String.fromCharCode gets too many arguments past about 125,000.
    const bytes = Uint8Array.from({ length: 1_100_000 }, (_, i) => i % 256);

    const encoded = await blobToBase64(new Blob([bytes], { type: 'audio/webm' }));

    expect(encoded).toBe(Buffer.from(bytes).toString('base64'));
  });
});
