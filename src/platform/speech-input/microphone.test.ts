import { afterEach, describe, expect, it, vi } from 'vitest';
import { MicrophoneError } from './errors';
import { type MicrophoneHost, openMicrophone } from './microphone';

/** A browser with a microphone at 48 kHz. */
function fakeHost({ suspended = false } = {}) {
  const track = { stop: vi.fn(), onended: null as (() => void) | null };
  const stream = { getTracks: () => [track], getAudioTracks: () => [track] };
  const node = { port: { onmessage: null as ((event: unknown) => void) | null }, connect: vi.fn() };
  const source = { connect: vi.fn(() => node) };
  const context = {
    state: suspended ? 'suspended' : 'running',
    sampleRate: 48_000,
    destination: {},
    audioWorklet: { addModule: vi.fn(async () => {}) },
    resume: vi.fn(async () => {}),
    close: vi.fn(async () => {}),
    createMediaStreamSource: vi.fn(() => source),
  };
  const host = {
    getUserMedia: vi.fn(async () => stream),
    createContext: () => context,
    createWorklet: () => node,
  };
  return {
    host: host as unknown as MicrophoneHost,
    getUserMedia: host.getUserMedia,
    track,
    context,
    node,
    source,
  };
}

describe('openMicrophone', () => {
  it('hands over what it hears at 16 kHz, until it is closed', async () => {
    const { host, getUserMedia, node, source, context, track } = fakeHost();
    const onAudio = vi.fn();
    const close = await openMicrophone(onAudio, () => {}, host);
    // The sound as it is: what browsers do to it for calls takes away from speech.
    expect(getUserMedia).toHaveBeenCalledExactlyOnceWith({
      audio: {
        channelCount: 1,
        echoCancellation: false,
        noiseSuppression: false,
        autoGainControl: false,
      },
    });
    expect(source.connect).toHaveBeenCalledWith(node);
    expect(node.connect).toHaveBeenCalledWith(context.destination);
    expect(context.resume).not.toHaveBeenCalled();

    node.port.onmessage?.({ data: new Float32Array(4800) });
    expect(onAudio.mock.lastCall?.[0].length).toBeGreaterThan(1500);
    expect(onAudio.mock.lastCall?.[0].length).toBeLessThanOrEqual(1600);

    close();
    expect(node.port.onmessage).toBeNull();
    expect(track.stop).toHaveBeenCalledOnce();
    expect(context.close).toHaveBeenCalledOnce();
  });

  it('tells when the microphone goes away', async () => {
    const { host, track } = fakeHost();
    const onEnd = vi.fn();
    await openMicrophone(() => {}, onEnd, host);
    track.onended?.();
    expect(onEnd).toHaveBeenCalledOnce();
  });

  it('wakes a browser that starts without sound', async () => {
    const { host, context } = fakeHost({ suspended: true });
    await openMicrophone(
      () => {},
      () => {},
      host,
    );
    expect(context.resume).toHaveBeenCalledOnce();
  });

  it.each([
    ['NotAllowedError', 'denied'],
    ['SecurityError', 'denied'],
    ['NotFoundError', 'no-microphone'],
    ['NotReadableError', 'busy'],
    ['TypeError', 'failed'],
  ])('explains %s as %s', async (name, reason) => {
    const { host, getUserMedia } = fakeHost();
    const cause = new DOMException('No', name);
    getUserMedia.mockRejectedValue(cause);
    const failed = openMicrophone(
      () => {},
      () => {},
      host,
    );
    await expect(failed).rejects.toBeInstanceOf(MicrophoneError);
    await expect(failed).rejects.toMatchObject({ reason, cause });
  });

  it('turns the microphone off when the rest fails', async () => {
    const { host, track, context } = fakeHost();
    context.audioWorklet.addModule.mockRejectedValue(new Error('Not found'));
    await expect(
      openMicrophone(
        () => {},
        () => {},
        host,
      ),
    ).rejects.toMatchObject({
      reason: 'failed',
    });
    expect(track.stop).toHaveBeenCalledOnce();
    expect(context.close).toHaveBeenCalledOnce();
  });
});

describe('the audio thread', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('collects what it hears, and hands it over 2048 samples at a time', async () => {
    const postMessage = vi.fn((_chunk: Float32Array, _moved: ArrayBuffer[]) => {});
    let Processor: (new () => { process(inputs: Float32Array[][]): boolean }) | undefined;
    vi.stubGlobal(
      'AudioWorkletProcessor',
      class {
        readonly port = { postMessage };
      },
    );
    vi.stubGlobal('registerProcessor', (name: string, processor: typeof Processor) => {
      expect(name).toBe('orbit-microphone');
      Processor = processor;
    });
    await import('./microphone-worklet');
    const processor = new (Processor as NonNullable<typeof Processor>)();

    const step = (at: number) => Float32Array.from({ length: 128 }, (_, i) => at * 128 + i);
    for (let at = 0; at < 33; at += 1) expect(processor.process([[step(at)]])).toBe(true);
    // No microphone for a moment, as while one replaces another.
    expect(processor.process([[]])).toBe(true);
    expect(processor.process([])).toBe(true);

    const chunks = postMessage.mock.calls.map(([chunk]) => chunk);
    expect(chunks.map((chunk) => chunk.length)).toEqual([2048, 2048]);
    expect(chunks.flatMap((chunk) => [...chunk])).toEqual(
      Array.from({ length: 4096 }, (_, i) => i),
    );
  });
});
