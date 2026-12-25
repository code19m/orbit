/**
 * The speech engine in WebAssembly: TinyASR behind engine/src/lib.rs. It runs on the thread that
 * calls it, which is a worker, because hearing a sentence takes longer than a frame.
 */

/** 16 kHz, mono: the only audio the engine takes. */
export const SAMPLE_RATE = 16_000;

/** What engine/src/lib.rs exports. A pointer is a place in `memory`. */
interface Exports {
  readonly memory: WebAssembly.Memory;
  alloc(bytes: number): number;
  dealloc(pointer: number, bytes: number): void;
  text_ptr(): number;
  text_len(): number;
  model_new(asr: number, asrBytes: number, vad: number, vadBytes: number): number;
  model_free(model: number): void;
  words_new(model: number, list: number, bytes: number): number;
  words_free(words: number): void;
  live_new(model: number, words: number, mode: number, modeBytes: number): number;
  live_push(live: number, pcm: number, samples: number): number;
  live_finish(live: number): void;
  live_free(live: number): void;
  clip(
    model: number,
    words: number,
    mode: number,
    modeBytes: number,
    pcm: number,
    samples: number,
  ): number;
}

/** A file on its way into the engine: its size unpacked, and its bytes piece by piece. */
export interface EngineFile {
  readonly bytes: number;
  readonly pieces: AsyncIterable<Uint8Array>;
}

export interface SpeechEngine {
  /** Loads a speech model with the voice detector it needs, and the English words it leans on. */
  load(
    model: EngineFile,
    voiceDetector: EngineFile,
    englishWords: Uint8Array,
  ): Promise<SpeechModel>;
}

/** One way a model can listen. */
export interface SpeechMode {
  /** Its name in the model. */
  readonly mode: string;
  /** The mode that hears what this one writes nothing for. Only live speech needs it. */
  readonly fallback?: string | undefined;
  /** Lean on the English words: right for a mode that hears English. */
  readonly english: boolean;
}

export interface SpeechModel {
  /** Hears someone as they speak. */
  live(mode: SpeechMode): LiveSpeech;
  /** Hears a whole clip. */
  clip(mode: SpeechMode, pcm: Float32Array): HeardClip;
  free(): void;
}

export interface LiveSpeech {
  push(pcm: Float32Array): {
    /** All that was said so far. The end of it can still change. */
    readonly text: string;
    /** Seconds since the last speech; null while nobody has spoken yet. */
    readonly quiet: number | null;
  };
  /** Ends it, and gives all that was said. */
  finish(): string;
  free(): void;
}

export interface HeardClip {
  readonly text: string;
  /**
   * How likely the words are, as the log-probability of all of them: 0 is certain. -Infinity
   * when nothing was heard.
   */
  readonly confidence: number;
}

/** The engine could not do what was asked. `message` is its own reason, for the console. */
export class EngineError extends Error {
  override readonly name = 'EngineError';
}

/** Starts the engine from its compiled file. */
export async function startEngine(
  module: WebAssembly.Module,
  now: () => number = () => performance.now(),
): Promise<SpeechEngine> {
  const instance = await WebAssembly.instantiate(module, { env: { now: () => now() / 1000 } });
  const engine = instance.exports as unknown as Exports;

  // Views are made for each use: the memory moves when it grows.
  const view = (pointer: number, bytes: number) =>
    new Uint8Array(engine.memory.buffer, pointer, bytes);
  const text = () => new TextDecoder().decode(view(engine.text_ptr(), engine.text_len()));
  const reserve = (bytes: number): number => {
    const pointer = engine.alloc(bytes);
    if (pointer === 0) throw new EngineError('Out of memory');
    return pointer;
  };
  /** Copies `data` in for as long as `use` runs. */
  const lend = <T>(data: Uint8Array | Float32Array, use: (pointer: number) => T): T => {
    const pointer = reserve(data.byteLength);
    view(pointer, data.byteLength).set(
      new Uint8Array(data.buffer, data.byteOffset, data.byteLength),
    );
    try {
      return use(pointer);
    } finally {
      engine.dealloc(pointer, data.byteLength);
    }
  };
  const lendText = <T>(value: string, use: (pointer: number, bytes: number) => T): T => {
    const bytes = new TextEncoder().encode(value);
    return lend(bytes, (pointer) => use(pointer, bytes.length));
  };

  /** Writes the pieces straight into the engine's memory, so a model is there only once. */
  const receive = async (file: EngineFile): Promise<number> => {
    const pointer = reserve(file.bytes);
    try {
      let at = 0;
      for await (const piece of file.pieces) {
        if (at + piece.length > file.bytes) throw new EngineError('The file is too long');
        view(pointer + at, piece.length).set(piece);
        at += piece.length;
      }
      if (at < file.bytes) throw new EngineError('The file is too short');
      return pointer;
    } catch (error) {
      engine.dealloc(pointer, file.bytes);
      throw error;
    }
  };

  const live = (model: number, words: number, { mode, fallback }: SpeechMode): LiveSpeech => {
    const modes = fallback === undefined ? mode : `${mode},${fallback}`;
    const pointer = lendText(modes, (at, bytes) => engine.live_new(model, words, at, bytes));
    if (pointer === 0) throw new EngineError(text());
    return {
      push(pcm) {
        const quiet = lend(pcm, (at) => engine.live_push(pointer, at, pcm.length));
        return { text: text(), quiet: quiet < 0 ? null : quiet };
      },
      finish() {
        engine.live_finish(pointer);
        return text();
      },
      free: () => engine.live_free(pointer),
    };
  };

  return {
    async load(modelFile, voiceDetectorFile, englishWords) {
      const vad = await receive(voiceDetectorFile);
      let model = 0;
      try {
        const asr = await receive(modelFile);
        model = engine.model_new(asr, modelFile.bytes, vad, voiceDetectorFile.bytes);
        engine.dealloc(asr, modelFile.bytes);
      } finally {
        engine.dealloc(vad, voiceDetectorFile.bytes);
      }
      if (model === 0) throw new EngineError(text());
      const list = lend(englishWords, (at) => engine.words_new(model, at, englishWords.length));
      const wordsFor = ({ english }: SpeechMode) => (english ? list : 0);
      return {
        live: (mode) => live(model, wordsFor(mode), mode),
        clip: (mode, pcm) => {
          const confidence = lendText(mode.mode, (at, bytes) =>
            lend(pcm, (audio) => engine.clip(model, wordsFor(mode), at, bytes, audio, pcm.length)),
          );
          if (Number.isNaN(confidence)) throw new EngineError(text());
          return { text: text(), confidence };
        },
        free() {
          engine.words_free(list);
          engine.model_free(model);
        },
      };
    },
  };
}
