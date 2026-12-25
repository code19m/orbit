import { type Accessor, createEffect, createSignal, onCleanup } from 'solid-js';
import type { LanguageCode } from '~/domain/content';
import { earsFor, type VoiceModel, voiceModels } from '~/domain/voice';
import licences from '../../../engine/LICENSE.txt?url';
import { DownloadError, type DownloadFailure } from './errors';
import type { Heard, Hearing } from './hearing';
import { createListener, type Listener, type Listening, type ListenOptions } from './listen';
import { MODEL_FILES, VOICE_DETECTOR, type VoiceFile } from './models';
import { isVoiceSupported } from './support';

/** Where the licences of the speech engine and of all it uses are. The app must ship them. */
export const VOICE_LICENCES_URL = licences;

/** Whether this device has the speech models for the learner's languages. Sizes are in bytes. */
export type VoiceFiles =
  | { readonly state: 'checking' }
  /** `size` is what is left to download. */
  | { readonly state: 'missing'; readonly size: number }
  | { readonly state: 'downloading'; readonly size: number; readonly received: number }
  | { readonly state: 'failed'; readonly size: number; readonly reason: DownloadFailure }
  | { readonly state: 'ready'; readonly size: number };

export interface VoiceListenOptions extends Omit<ListenOptions, 'ears'> {
  /** What may be spoken: at least one that {@link VoiceInput.hears}. */
  readonly languages: readonly LanguageCode[];
}

/**
 * Voice input on this device (ADR 0021): the speech models it needs, and listening with them.
 * Nothing that is said leaves the device.
 */
export interface VoiceInput {
  /** Whether this browser can do it at all. */
  readonly supported: boolean;
  readonly files: Accessor<VoiceFiles>;
  /** Downloads what is missing. Resolves to whether this device then has everything. */
  download(): Promise<boolean>;
  cancelDownload(): void;
  /** Removes the models from this device. */
  remove(): Promise<void>;
  /** Settles once it is known what this device has: when `files` is no longer "checking". */
  whenChecked(): Promise<void>;
  /** Settles once this device has the models: when `files` is "ready". */
  whenReady(): Promise<void>;
  /** Whether the models for the learner's languages hear this one. */
  hears(language: LanguageCode): boolean;
  /**
   * Listens with the models that {@link VoiceInput.files} says are ready. There is one microphone:
   * a listening that is still going on ends with what was said.
   */
  listen(options: VoiceListenOptions): Listening;
}

/** The parts of the device that voice input uses. Tests pass fakes. */
export interface VoiceInputHost {
  readonly supported: boolean;
  readonly listener: Listener;
  missingFiles(files: readonly VoiceFile[]): Promise<VoiceFile[]>;
  fetchFile(
    file: VoiceFile,
    options: { signal: AbortSignal; onProgress: (received: number) => void },
  ): Promise<void>;
  keepOnly(files: readonly VoiceFile[]): Promise<void>;
}

/** Loaded beside the app, which does not wait for it. */
const files = () => import('./files');

const browser = (): VoiceInputHost => ({
  supported: isVoiceSupported(),
  listener: createListener(),
  missingFiles: async (...of) => (await files()).missingFiles(...of),
  fetchFile: async (...of) => (await files()).fetchFile(...of),
  keepOnly: async (...of) => (await files()).keepOnly(...of),
});

const sizeOf = (files: readonly VoiceFile[]) =>
  files.reduce((size, { download }) => size + download, 0);

/**
 * `languages` are the learner's translation languages; English is always heard too. `app/`
 * creates one instance, under an owner, and shares it.
 */
export function createVoiceInput(
  languages: Accessor<readonly LanguageCode[]>,
  host: VoiceInputHost = browser(),
): VoiceInput {
  const [files, setFiles] = createSignal<VoiceFiles>({ state: 'checking' }, { ownedWrite: true });
  // A copy for the logic: a signal read returns the old value until the next flush.
  let ready = false;
  const waiting: (() => void)[] = [];
  const show = (next: VoiceFiles) => {
    setFiles(next);
    ready = next.state === 'ready';
    if (ready) for (const tell of waiting.splice(0)) tell();
  };
  let models: readonly VoiceModel[] = [];
  let wanted: readonly VoiceFile[] = [];
  let missing: readonly VoiceFile[] = [];
  let downloading: AbortController | undefined;
  let last: Listening | undefined;
  /** The last look at what this device has. */
  let checked = Promise.resolve();

  /** Looks at what this device has. An older look that ends late says nothing. */
  const look = async () => {
    const files = wanted;
    const found = await host.missingFiles(files).catch(() => files);
    if (files !== wanted || downloading) return;
    missing = found;
    if (missing.length > 0) {
      show({ state: 'missing', size: sizeOf(missing) });
    } else {
      show({ state: 'ready', size: sizeOf(files) });
      // What another choice of languages left behind.
      await host.keepOnly(files).catch(() => {});
    }
  };
  const check = () => {
    checked = look();
    return checked;
  };

  if (host.supported) {
    createEffect(
      () => voiceModels(languages()),
      (next) => {
        if (next.join() === models.join()) return;
        models = next;
        wanted = [VOICE_DETECTOR, ...models.map((model) => MODEL_FILES[model])];
        downloading?.abort();
        downloading = undefined;
        show({ state: 'checking' });
        void check();
      },
    );
  }
  onCleanup(() => {
    downloading?.abort();
    host.listener.stop();
  });

  return {
    supported: host.supported,
    files,
    async download() {
      if (downloading || missing.length === 0) return false;
      const controller = new AbortController();
      const { signal } = controller;
      downloading = controller;
      const size = sizeOf(missing);
      let shown = 0;
      const step = (received: number) => {
        shown = received;
        show({ state: 'downloading', size, received });
      };
      step(0);
      try {
        for (const file of missing) {
          const before = size - sizeOf(missing);
          const onProgress = (bytes: number) => {
            // The size differs a little between the sources. A hundred steps show that it moves.
            const received = Math.min(before + bytes, size);
            if (!signal.aborted && Math.abs(received - shown) >= size / 100) step(received);
          };
          await host.fetchFile(file, { signal, onProgress });
          signal.throwIfAborted();
          missing = missing.slice(1);
        }
        downloading = undefined;
        await check();
        return true;
      } catch (error) {
        // Whoever aborted it has said what comes next.
        if (signal.aborted) return false;
        downloading = undefined;
        const reason = error instanceof DownloadError ? error.reason : 'connection';
        show({ state: 'failed', size: sizeOf(missing), reason });
        return false;
      }
    },
    cancelDownload() {
      downloading?.abort();
      downloading = undefined;
      void check();
    },
    async remove() {
      host.listener.stop();
      await host.keepOnly([]).catch(() => {});
      await check();
    },
    whenChecked: () => checked,
    whenReady: () =>
      new Promise((resolve) => {
        if (ready) resolve();
        else waiting.push(resolve);
      }),
    hears: (language) => earsFor([language], voiceModels(languages())).length > 0,
    listen({ languages: spoken, ...on }) {
      last?.finish();
      const listening = host.listener.listen({ ears: earsFor(spoken, models), ...on });
      last = listening;
      // The browser may have removed the models to make room: then the learner is offered them again.
      listening.done.catch(() => check());
      return listening;
    },
  };
}

export type { Heard, Hearing, Listening };
