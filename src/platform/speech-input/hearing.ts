import type { Ear, VoiceModel } from '~/domain/voice';
import { SAMPLE_RATE, type SpeechModel } from './engine';

/** What was said, and the ear that heard it. */
export interface Heard {
  readonly text: string;
  readonly ear: Ear;
}

/** What is known while someone speaks. */
export interface Hearing {
  /** All that was said so far. Null when several ears listen: only the end tells which is right. */
  readonly text: string | null;
  readonly ear: Ear;
  /** Seconds since the last speech; null while nobody has spoken yet. */
  readonly quiet: number | null;
  /** Seconds of sound that this is about. A slow device can be behind the microphone. */
  readonly seconds: number;
}

/** From the page to the worker, on the port of one listening: audio at 16 kHz, or its end. */
export type ToHearer = Float32Array<ArrayBuffer> | 'finish' | 'cancel';

/** From the worker to the page. `heard` is the last word; `failed` says why there is none. */
export type FromHearer =
  | { readonly hearing: Hearing }
  | { readonly heard: Heard }
  | { readonly failed: string };

/** Listens to one person from beginning to end. After `free` it is gone. */
export interface Hearer {
  push(pcm: Float32Array<ArrayBuffer>): Hearing;
  finish(): Heard;
  free(): void;
}

/**
 * Starts to listen with the models that `ears` name, first to last.
 *
 * One ear writes the words as they are spoken. Several listen for different languages, and only
 * the whole tells which language it was: each hears all of it at the end, and the words that are
 * likeliest as speech win. Until then there is no text, rather than one in the wrong language.
 */
export function createHearer(ears: readonly Ear[], models: readonly SpeechModel[]): Hearer {
  const [ear, ...others] = ears as [Ear, ...Ear[]];
  const live = (models[0] as SpeechModel).live(ear);
  let samples = 0;
  const hear = (pcm: Float32Array): Hearing => {
    samples += pcm.length;
    return { ...live.push(pcm), ear, seconds: samples / SAMPLE_RATE };
  };
  if (others.length === 0) {
    return { push: hear, finish: () => ({ text: live.finish(), ear }), free: live.free };
  }
  const said: Float32Array[] = [];
  return {
    push(pcm) {
      said.push(pcm);
      return { ...hear(pcm), text: null };
    },
    finish() {
      const whole = new Float32Array(said.reduce((length, pcm) => length + pcm.length, 0));
      let at = 0;
      for (const pcm of said) {
        whole.set(pcm, at);
        at += pcm.length;
      }
      let best: Heard = { text: '', ear };
      let likeliest = Number.NEGATIVE_INFINITY;
      for (const [i, one] of ears.entries()) {
        const { text, confidence } = (models[i] as SpeechModel).clip(one, whole);
        if (confidence <= likeliest) continue;
        likeliest = confidence;
        best = { text, ear: one };
      }
      return best;
    },
    free: live.free,
  };
}

/**
 * One listening, for the page at the other end of `port`: the audio comes in, and the words go
 * out. `load` gives the model of an ear.
 */
export async function serve(
  port: MessagePort,
  ears: readonly Ear[],
  load: (model: VoiceModel) => Promise<SpeechModel>,
): Promise<void> {
  const tell = (message: FromHearer) => port.postMessage(message);
  // What is said while the models load waits its turn.
  const waiting: ToHearer[] = [];
  let take = (said: ToHearer): void => {
    waiting.push(said);
  };
  port.onmessage = ({ data }: MessageEvent<ToHearer>) => take(data);
  try {
    const models: SpeechModel[] = [];
    for (const { model } of ears) models.push(await load(model));
    if (waiting.at(-1) === 'cancel') return;
    const hearer = createHearer(ears, models);
    take = (said) => {
      if (typeof said !== 'string') {
        tell({ hearing: hearer.push(said) });
        return;
      }
      // Firefox still delivers what was on its way when the port closed: `cancel` after `finish`.
      take = () => {};
      if (said === 'finish') tell({ heard: hearer.finish() });
      hearer.free();
      port.close();
    };
    for (const said of waiting) take(said);
  } catch (error) {
    tell({ failed: String(error) });
  }
}
