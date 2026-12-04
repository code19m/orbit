import { Buffer } from 'node:buffer';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FakeEventSource } from '~/test/fake-events';
import {
  blobToBase64,
  isRecordingSupported,
  MAX_RECORDING_MS,
  type MediaRecorderLike,
  pickMimeType,
  type RecorderHost,
  RecordingError,
  startRecording,
} from './recorder';

const AUDIO = new Blob(['opus frames'], { type: 'audio/webm;codecs=opus' });

class FakeRecorder
  extends FakeEventSource<{
    dataavailable: { data: Blob };
    stop: undefined;
    error: { error: unknown };
  }>
  implements MediaRecorderLike
{
  state: RecordingState = 'inactive';

  constructor(readonly mimeType: string) {
    super();
  }

  start() {
    this.state = 'recording';
  }

  /** Like the browser: throws when not recording, and sends the data and `stop` a little later. */
  stop() {
    if (this.state === 'inactive') throw new DOMException('Not recording.', 'InvalidStateError');
    this.state = 'inactive';
    queueMicrotask(() => {
      this.emit('dataavailable', { data: AUDIO });
      this.emit('stop', undefined);
    });
  }
}

class FakeTrack {
  stopped = false;
  stop() {
    this.stopped = true;
  }
}

function setup(recordError?: unknown) {
  const track = new FakeTrack();
  const requested: MediaRecorderOptions[] = [];
  let recorder: FakeRecorder | undefined;
  const host: RecorderHost = {
    openMicrophone: async () => ({
      tracks: [track],
      record(options) {
        if (recordError) throw recordError;
        requested.push(options);
        recorder = new FakeRecorder('audio/webm;codecs=opus');
        return recorder;
      },
    }),
    isTypeSupported: (type) => ['audio/webm;codecs=opus', 'audio/webm'].includes(type),
    now: () => Date.now(),
  };
  const current = () => {
    if (!recorder) throw new Error('No recorder was created.');
    return recorder;
  };
  return { host, track, requested, recorder: current };
}

describe('pickMimeType', () => {
  it.each([
    {
      browser: 'Chrome',
      supported: ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4'],
      want: 'audio/webm;codecs=opus',
    },
    { browser: 'Safari', supported: ['audio/mp4'], want: 'audio/mp4' },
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

  it('stop() resolves with the clip and turns the microphone off', async () => {
    const { host, track, requested } = setup();
    const recording = await startRecording({}, host);
    expect(requested).toEqual([{ mimeType: 'audio/webm;codecs=opus' }]);
    expect(track.stopped).toBe(false);

    vi.advanceTimersByTime(2500);
    const clip = await recording.stop();

    expect(clip).toEqual({ blob: expect.any(Blob), mimeType: 'audio/webm', durationMs: 2500 });
    expect(await clip.blob.text()).toBe('opus frames');
    expect(track.stopped).toBe(true);
    await expect(recording.done).resolves.toBe(clip);
  });

  it('stops by itself at maxMs and reports the time recorded each second', async () => {
    const { host, track } = setup();
    const ticks: number[] = [];
    const recording = await startRecording({ maxMs: 3000, onTick: (ms) => ticks.push(ms) }, host);

    await vi.advanceTimersByTimeAsync(3000);

    await expect(recording.done).resolves.toMatchObject({ durationMs: 3000 });
    expect(ticks).toEqual([1000, 2000]);
    expect(track.stopped).toBe(true);
  });

  it('cancel() drops the audio, turns the microphone off and stops the timer', async () => {
    const { host, track, recorder } = setup();
    const onTick = vi.fn();
    const recording = await startRecording({ onTick }, host);
    let settled = false;
    recording.done.then(
      () => (settled = true),
      () => (settled = true),
    );

    recording.cancel();
    await vi.advanceTimersByTimeAsync(MAX_RECORDING_MS + 1000);

    expect(track.stopped).toBe(true);
    expect(recorder().state).toBe('inactive');
    expect(onTick).not.toHaveBeenCalled();
    expect(settled).toBe(false);
  });

  it('rejects done and turns the microphone off when the recorder fails', async () => {
    const { host, track, recorder } = setup();
    const recording = await startRecording({}, host);
    const cause = new DOMException('The device was lost.', 'UnknownError');

    recorder().emit('error', { error: cause });

    await expect(recording.done).rejects.toMatchObject({ reason: 'failed', cause });
    expect(track.stopped).toBe(true);
  });

  it('turns the microphone off when the recorder cannot be created', async () => {
    const { host, track } = setup(new DOMException('No encoder.', 'NotSupportedError'));

    await expect(startRecording({}, host)).rejects.toMatchObject({ reason: 'failed' });
    expect(track.stopped).toBe(true);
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

describe('blobToBase64', () => {
  it('encodes every byte value, past one chunk, with no data: prefix', async () => {
    const bytes = Uint8Array.from({ length: 100_000 }, (_, i) => i % 256);

    const encoded = await blobToBase64(new Blob([bytes], { type: 'audio/webm' }));

    expect(encoded).toBe(Buffer.from(bytes).toString('base64'));
  });
});
