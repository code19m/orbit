import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Ear } from '~/domain/voice';
import { ListenError, MicrophoneError } from './errors';
import type { FromHearer, Hearing, ToHearer } from './hearing';
import { createListener, type HearingWorker, type ListenerHost } from './listen';

const EAR: Ear = { model: 'uz', mode: 'uz-Latin-Russian', english: true };
const heard = (text: string, quiet: number | null = 0): Hearing => ({
  text,
  quiet,
  seconds: 1,
  ear: EAR,
});

/** One end of a port that delivers at once, so that a test need not wait. */
class FakePort {
  onmessage: ((event: { data: unknown }) => void) | null = null;
  other: FakePort | undefined;
  closed = false;
  readonly received: unknown[] = [];
  postMessage(data: unknown) {
    if (this.closed || !this.other) return;
    this.other.received.push(data);
    this.other.onmessage?.({ data });
  }
  close() {
    this.closed = true;
  }
}
class FakeChannel {
  readonly port1 = new FakePort();
  readonly port2 = new FakePort();
  constructor() {
    this.port1.other = this.port2;
    this.port2.other = this.port1;
  }
}

interface Hired {
  worker: HearingWorker;
  terminate: ReturnType<typeof vi.fn>;
  /** The worker's end of each listening. */
  ports: FakePort[];
  ears: (readonly Ear[])[];
}

function setup(open?: ListenerHost['openMicrophone']) {
  const hired: Hired[] = [];
  const close = vi.fn();
  let audio: Parameters<ListenerHost['openMicrophone']>[0] = () => {};
  let unplug = () => {};
  const listener = createListener({
    createWorker() {
      const terminate = vi.fn();
      const ports: FakePort[] = [];
      const ears: (readonly Ear[])[] = [];
      const worker = {
        terminate,
        onerror: null,
        postMessage(asked: readonly Ear[], [port]: FakePort[]) {
          ears.push(asked);
          ports.push(port as FakePort);
        },
      } as unknown as HearingWorker;
      hired.push({ worker, terminate, ports, ears });
      return worker;
    },
    openMicrophone:
      open ??
      (async (onAudio, onEnd) => {
        audio = onAudio;
        unplug = onEnd;
        return close;
      }),
  });
  const on = { onStart: vi.fn(), onHearing: vi.fn(), onLevel: vi.fn() };
  const start = () => listener.listen({ ears: [EAR], ...on });
  const last = () => hired.at(-1) as Hired;
  const port = () => last().ports.at(-1) as FakePort;
  return {
    listener,
    ...on,
    start,
    hired,
    close,
    port,
    last,
    /** What the page has said to the worker. */
    asked: () => port().received as ToHearer[],
    say: (message: FromHearer) => port().postMessage(message),
    hear: (loudness = 0.1) => audio(new Float32Array(160).fill(loudness)),
    unplug: () => unplug(),
  };
}

/** The microphone has opened, or has failed to. */
const opened = () => vi.advanceTimersByTimeAsync(0);

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal('MessageChannel', FakeChannel);
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('createListener', () => {
  it('passes the sound to the worker, and its words to the page', async () => {
    const { start, onStart, onHearing, onLevel, hear, say, asked, last, close, port } = setup();
    const listening = start();
    expect(last().ears).toEqual([[EAR]]);
    expect(onStart).not.toHaveBeenCalled();
    await opened();
    expect(onStart).toHaveBeenCalledOnce();

    hear();
    expect(asked()).toEqual([new Float32Array(160).fill(0.1)]);
    // 0.1 is -20 dB: loud, and not the loudest.
    expect(onLevel).toHaveBeenLastCalledWith(expect.closeTo(0.89, 2), 0.01);
    hear();
    expect(onLevel).toHaveBeenLastCalledWith(expect.closeTo(0.89, 2), 0.02);
    say({ hearing: heard('Salom') });
    expect(onHearing).toHaveBeenCalledExactlyOnceWith(heard('Salom'));

    listening.finish();
    await vi.advanceTimersByTimeAsync(249);
    // The end of the last word is still on its way.
    expect(close).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(close).toHaveBeenCalledOnce();
    expect(asked().at(-1)).toBe('finish');

    // What was heard before the end is no longer news.
    say({ hearing: heard('Salom.') });
    expect(onHearing).toHaveBeenCalledOnce();
    say({ heard: { text: 'Salom, dunyo.', ear: EAR } });
    await expect(listening.done).resolves.toEqual({ text: 'Salom, dunyo.', ear: EAR });
    expect(port().other?.closed).toBe(true);
  });

  it('ends at once for someone who has fallen silent', async () => {
    const { start, hear, say, asked } = setup();
    const listening = start();
    await opened();
    hear();
    say({ hearing: heard('Salom', 0.25) });
    listening.finish();
    expect(asked().at(-1)).toBe('finish');
  });

  it('is over when the microphone goes away, with what was said', async () => {
    const { start, hear, unplug, say, asked } = setup();
    const listening = start();
    await opened();
    hear();
    unplug();
    expect(asked().at(-1)).toBe('finish');
    say({ heard: { text: 'Salom', ear: EAR } });
    await expect(listening.done).resolves.toEqual({ text: 'Salom', ear: EAR });
  });

  it('says so when the microphone goes away before a word was said', async () => {
    const { start, hear, unplug, say } = setup();
    // After a cough, which are no words.
    const coughed = start();
    await opened();
    hear();
    unplug();
    say({ heard: { text: '', ear: EAR } });
    await expect(coughed.done).rejects.toMatchObject({ reason: 'busy' });
    // After no sound at all.
    const quiet = start();
    await opened();
    unplug();
    await expect(quiet.done).rejects.toMatchObject({ reason: 'busy' });
  });

  it('forgets what was said when it is cancelled', async () => {
    const { start, close, asked, say, hear } = setup();
    const listening = start();
    const settled = vi.fn();
    listening.done.then(settled, settled);
    await opened();
    hear();
    listening.cancel();
    listening.cancel();
    expect(close).toHaveBeenCalledOnce();
    expect(asked().at(-1)).toBe('cancel');
    say({ heard: { text: 'Salom', ear: EAR } });
    await opened();
    expect(settled).not.toHaveBeenCalled();
  });

  it('closes a microphone that opens after it is over', async () => {
    const { start, close, onStart } = setup();
    start().cancel();
    await opened();
    expect(close).toHaveBeenCalledOnce();
    expect(onStart).not.toHaveBeenCalled();
  });

  it('has heard nothing when it ends before the microphone is open', async () => {
    const { start, close, onStart, asked } = setup();
    const listening = start();
    listening.finish();
    await expect(listening.done).resolves.toEqual({ text: '', ear: EAR });
    expect(asked()).toEqual(['cancel']);
    await opened();
    expect(close).toHaveBeenCalledOnce();
    expect(onStart).not.toHaveBeenCalled();
  });

  it.each([
    [new MicrophoneError('denied'), 'denied'],
    [new Error('Something unknown'), 'failed'],
  ])('fails when the microphone does not open: %s', async (cause, reason) => {
    const { start, asked } = setup(async () => {
      throw cause;
    });
    const { done } = start();
    await expect(done).rejects.toEqual(new ListenError(reason as ListenError['reason']));
    await expect(done).rejects.toMatchObject({ cause });
    expect(asked()).toEqual(['cancel']);
  });

  it('says when the microphone gives nothing at all', async () => {
    const { start, hear, close } = setup();
    const listening = start();
    const failed = expect(listening.done).rejects.toMatchObject({ reason: 'silent' });
    await opened();
    hear(0);
    listening.finish();
    await vi.advanceTimersByTimeAsync(250);
    await failed;
    expect(close).toHaveBeenCalledOnce();
  });

  it('keeps the worker for the next listening, and ends it after three idle minutes', async () => {
    const { start, hired, last } = setup();
    start().cancel();
    await vi.advanceTimersByTimeAsync(2 * 60_000);
    const second = start();
    await vi.advanceTimersByTimeAsync(10 * 60_000);
    expect(hired).toHaveLength(1);
    expect(last().ports).toHaveLength(2);

    second.cancel();
    await vi.advanceTimersByTimeAsync(3 * 60_000 - 1);
    expect(last().terminate).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(last().terminate).toHaveBeenCalledOnce();
    start().cancel();
    expect(hired).toHaveLength(2);
  });

  it('fails when the engine does, and starts a new worker the next time', async () => {
    const { start, say, hired } = setup();
    const { done } = start();
    say({ failed: 'EngineError: bad file' });
    await expect(done).rejects.toMatchObject({ reason: 'engine', cause: 'EngineError: bad file' });
    expect(hired[0]?.terminate).toHaveBeenCalledOnce();
    start().cancel();
    expect(hired).toHaveLength(2);
  });

  it('fails when the worker breaks or is stopped', async () => {
    const { start, last, listener } = setup();
    const broken = start();
    last().worker.onerror?.call(last().worker as Worker, { message: 'Boom' } as ErrorEvent);
    await expect(broken.done).rejects.toMatchObject({ reason: 'engine', cause: 'Boom' });

    const stopped = start();
    listener.stop();
    await expect(stopped.done).rejects.toMatchObject({ reason: 'engine' });
  });
});
