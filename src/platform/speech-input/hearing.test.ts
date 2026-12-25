import { describe, expect, it, vi } from 'vitest';
import type { Ear } from '~/domain/voice';
import type { HeardClip, SpeechMode, SpeechModel } from './engine';
import { createHearer, type FromHearer, serve, type ToHearer } from './hearing';

const UZ: Ear = { model: 'uz', mode: 'uz-Latin-Russian', english: true };
const ES: Ear = { model: 'en-es-it-pt', mode: 'es', english: false };

/** Half a second of sound. */
const sound = () => new Float32Array(8000).fill(0.1);

/** A model that hears `text`, and `clip` when it hears the whole. */
function fakeModel(text: string, clip: HeardClip = { text, confidence: -1 }) {
  let pushed = 0;
  const free = vi.fn();
  const model = {
    live: vi.fn((_mode: SpeechMode) => ({
      push: () => {
        pushed += 1;
        return { text: text.slice(0, pushed), quiet: pushed === 1 ? null : 0.2 };
      },
      finish: () => text,
      free,
    })),
    clip: vi.fn((_mode: SpeechMode, _pcm: Float32Array) => clip),
    free: vi.fn(),
  } satisfies SpeechModel;
  return { model, free };
}

describe('createHearer', () => {
  it('writes the words as they come when one ear hears it all', () => {
    const { model, free } = fakeModel('Salom');
    const hearer = createHearer([UZ], [model]);
    expect(model.live).toHaveBeenCalledExactlyOnceWith(UZ);

    expect(hearer.push(sound())).toEqual({ text: 'S', quiet: null, seconds: 0.5, ear: UZ });
    expect(hearer.push(sound())).toEqual({ text: 'Sa', quiet: 0.2, seconds: 1, ear: UZ });
    expect(hearer.finish()).toEqual({ text: 'Salom', ear: UZ });
    expect(model.clip).not.toHaveBeenCalled();
    hearer.free();
    expect(free).toHaveBeenCalledOnce();
  });

  it('writes nothing until the end when several ears listen, and then what is likeliest', () => {
    const uz = fakeModel('ola', { text: 'ola', confidence: -9 });
    const es = fakeModel('', { text: 'Hola.', confidence: -2 });
    const hearer = createHearer([UZ, ES], [uz.model, es.model]);
    expect(hearer.push(sound())).toMatchObject({ text: null, quiet: null });
    // How long it has been quiet is known all the same.
    expect(hearer.push(sound())).toMatchObject({ text: null, quiet: 0.2, seconds: 1 });

    expect(hearer.finish()).toEqual({ text: 'Hola.', ear: ES });
    for (const [ear, { clip }] of [
      [UZ, uz.model],
      [ES, es.model],
    ] as const) {
      // Each heard the whole.
      expect(clip).toHaveBeenCalledOnce();
      expect(clip.mock.calls[0]?.[0]).toBe(ear);
      expect(clip.mock.calls[0]?.[1]).toHaveLength(16_000);
    }
  });

  it('gives nothing when no ear heard words', () => {
    const nothing: HeardClip = { text: '', confidence: Number.NEGATIVE_INFINITY };
    const models = [fakeModel('', nothing).model, fakeModel('', nothing).model];
    const hearer = createHearer([UZ, ES], models);
    hearer.push(sound());
    expect(hearer.finish()).toEqual({ text: '', ear: UZ });
  });
});

describe('serve', () => {
  /** A page at the other end of a port, and a model that loads when the test says so. */
  function setup() {
    const told: FromHearer[] = [];
    const port = {
      onmessage: null as ((event: MessageEvent<ToHearer>) => void) | null,
      postMessage: (message: FromHearer) => told.push(message),
      close: vi.fn(),
    };
    const { model, free } = fakeModel('Salom');
    let loaded = (_model: SpeechModel) => {};
    let broken = (_error: Error) => {};
    const load = vi.fn(
      () =>
        new Promise<SpeechModel>((resolve, reject) => {
          loaded = resolve;
          broken = reject;
        }),
    );
    const served = serve(port as unknown as MessagePort, [UZ], load);
    return {
      told,
      port,
      model,
      free,
      load,
      say: (said: ToHearer) => port.onmessage?.({ data: said } as MessageEvent<ToHearer>),
      async loads() {
        loaded(model);
        await served;
      },
      async breaks() {
        broken(new Error('Not on this device'));
        await served;
      },
    };
  }

  it('hears what was said while the models loaded, and then the rest', async () => {
    const { say, loads, load, told, free, port } = setup();
    expect(load).toHaveBeenCalledExactlyOnceWith('uz');
    say(sound());
    expect(told).toEqual([]);
    await loads();
    say(sound());
    say('finish');
    expect(told).toEqual([
      { hearing: { text: 'S', quiet: null, seconds: 0.5, ear: UZ } },
      { hearing: { text: 'Sa', quiet: 0.2, seconds: 1, ear: UZ } },
      { heard: { text: 'Salom', ear: UZ } },
    ]);
    expect(free).toHaveBeenCalledOnce();
    expect(port.close).toHaveBeenCalledOnce();
  });

  it('is over once, whatever still comes', async () => {
    const { say, loads, told, free, model } = setup();
    await loads();
    say('finish');
    // The page closes its end with this once it has the words.
    say('cancel');
    say(sound());
    expect(told).toHaveLength(1);
    expect(free).toHaveBeenCalledOnce();
    expect(model.free).not.toHaveBeenCalled();
  });

  it('hears nothing for a page that has left', async () => {
    const { say, loads, told, free, model } = setup();
    say(sound());
    say('cancel');
    await loads();
    expect(told).toEqual([]);
    expect(model.live).not.toHaveBeenCalled();
    expect(free).not.toHaveBeenCalled();
  });

  it('says when a model does not load', async () => {
    const { breaks, told } = setup();
    await breaks();
    expect(told).toEqual([{ failed: 'Error: Not on this device' }]);
  });
});
