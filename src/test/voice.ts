import { createSignal, flush } from 'solid-js';
import { vi } from 'vitest';
import type { LanguageCode } from '~/domain/content';
import type { Ear } from '~/domain/voice';
import type { VoiceFiles, VoiceInput, VoiceListenOptions } from '~/platform';

/** Voice input where the browser cannot do it, as in jsdom: no field has a microphone. */
export const noVoice: VoiceInput = {
  supported: false,
  files: () => ({ state: 'checking' }),
  download: async () => false,
  cancelDownload: () => {},
  remove: async () => {},
  whenChecked: async () => {},
  hears: () => false,
  listen: () => {
    throw new Error('Voice input is not supported');
  },
};

/** Hears English, Uzbek and Russian, as the learner's model does. */
export const EAR: Ear = { model: 'uz', mode: 'uz-Latin-Russian', english: true };

/** Someone speaking, as a test plays them. */
export interface Speaker {
  readonly options: VoiceListenOptions;
  readonly finish: ReturnType<typeof vi.fn>;
  readonly cancel: ReturnType<typeof vi.fn>;
  /** The microphone is on. */
  start(): void;
  /** What was said so far; null when only the end tells. */
  say(text: string | null, more?: { quiet?: number | null; seconds?: number; ear?: Ear }): void;
  /** All that was said. */
  end(text: string, ear?: Ear): Promise<void>;
  fail(error: Error): Promise<void>;
}

/** Voice input that hears what a test says. The models are there unless a test says otherwise. */
export function createFakeVoice() {
  const [files, setFiles] = createSignal<VoiceFiles>({ state: 'ready', size: 36_100_000 });
  const speakers: Speaker[] = [];
  let known = () => {};
  const settled = async () => {
    await Promise.resolve();
    await Promise.resolve();
    flush();
  };
  const voice = {
    supported: true,
    files,
    download: vi.fn(async () => true),
    cancelDownload: vi.fn(),
    remove: vi.fn(async () => {}),
    whenChecked: () =>
      new Promise<void>((resolve) => {
        known = resolve;
      }),
    hears: vi.fn((_language: LanguageCode) => true),
    listen(options: VoiceListenOptions) {
      const finish = vi.fn();
      const cancel = vi.fn();
      let resolve: (heard: { text: string; ear: Ear }) => void;
      let reject: (error: Error) => void;
      const done = new Promise<{ text: string; ear: Ear }>((heard, failed) => {
        resolve = heard;
        reject = failed;
      });
      speakers.push({
        options,
        finish,
        cancel,
        start() {
          options.onStart();
          flush();
        },
        say(text, { quiet = 0, seconds = 1, ear = EAR } = {}) {
          options.onHearing({ text, quiet, seconds, ear });
          flush();
        },
        async end(text, ear = EAR) {
          resolve({ text, ear });
          await settled();
        },
        async fail(error) {
          reject(error);
          await settled();
        },
      });
      return { done, finish, cancel };
    },
  } satisfies VoiceInput;
  return {
    voice,
    setFiles(next: VoiceFiles) {
      setFiles(next);
      flush();
      if (next.state !== 'checking') known();
    },
    /** Who speaks now, or spoke last. */
    speaker(): Speaker {
      const last = speakers.at(-1);
      if (!last) throw new Error('Nobody was asked to speak');
      return last;
    },
    /** How many times a field listened. */
    times: () => speakers.length,
  };
}
