// A .tsx test so it runs with Solid's browser build, as the app does (see prefs.test.tsx).
import { createRoot, createSignal, flush } from 'solid-js';
import { describe, expect, it, onTestFinished, vi } from 'vitest';
import type { LanguageCode } from '~/domain/content';
import type { Ear } from '~/domain/voice';
import { DownloadError } from './errors';
import type { ListenOptions } from './listen';
import { MODEL_FILES, VOICE_DETECTOR, type VoiceFile } from './models';
import { createVoiceInput, type VoiceInputHost } from './voice-input';

const DETECTOR = VOICE_DETECTOR.download;
const UZ = MODEL_FILES.uz.download;
const DE = MODEL_FILES['fr-de'].download;

/** Lets pending promises and signal writes settle. */
async function settle() {
  for (let round = 0; round < 10; round += 1) await Promise.resolve();
  flush();
}

type Fetch = Parameters<VoiceInputHost['fetchFile']>[1];

/** A device that has `kept`, and whose downloads end when the test says so. */
function setup({ kept = [] as VoiceFile[], supported = true } = {}) {
  const device = new Set(kept);
  const fetches: (Fetch & { file: VoiceFile; land(): void; fail(error: Error): void })[] = [];
  const listenings: (ListenOptions & {
    finish: ReturnType<typeof vi.fn>;
    fail(error: Error): void;
  })[] = [];
  const stop = vi.fn();
  const host = {
    supported,
    listener: {
      listen(options) {
        const finish = vi.fn();
        let fail = (_error: Error) => {};
        const done = new Promise<never>((_, reject) => {
          fail = reject;
        });
        listenings.push({ ...options, finish, fail });
        return { done, finish, cancel: () => {} };
      },
      stop,
    },
    missingFiles: vi.fn(async (files: readonly VoiceFile[]) =>
      files.filter((file) => !device.has(file)),
    ),
    fetchFile: vi.fn(
      (file: VoiceFile, options: Fetch) =>
        new Promise<void>((resolve, reject) => {
          options.signal.addEventListener('abort', () => reject(options.signal.reason));
          fetches.push({
            ...options,
            file,
            land() {
              device.add(file);
              resolve();
            },
            fail: reject,
          });
        }),
    ),
    keepOnly: vi.fn(async (files: readonly VoiceFile[]) => {
      for (const file of [...device]) if (!files.includes(file)) device.delete(file);
    }),
  } satisfies VoiceInputHost;
  const [languages, setLanguages] = createSignal<LanguageCode[]>(['uz', 'ru']);
  const { voice, dispose } = createRoot((dispose) => ({
    voice: createVoiceInput(languages, host),
    dispose,
  }));
  onTestFinished(dispose);
  flush();
  return {
    voice,
    host,
    device,
    stop,
    dispose,
    listenings,
    setLanguages(next: LanguageCode[]) {
      setLanguages(next);
      flush();
    },
    fetches,
    last: () => fetches.at(-1) as (typeof fetches)[number],
    files: () => {
      flush();
      return voice.files();
    },
  };
}

const all = [VOICE_DETECTOR, MODEL_FILES.uz];
const on = { onStart: () => {}, onHearing: () => {}, onLevel: () => {} };

describe('createVoiceInput', () => {
  it('downloads what is missing, and shows how it goes', async () => {
    const { voice, files, fetches, last } = setup();
    expect(files()).toEqual({ state: 'checking' });
    await settle();
    expect(files()).toEqual({ state: 'missing', size: DETECTOR + UZ });

    const ready = voice.download();
    expect(files()).toEqual({ state: 'downloading', size: DETECTOR + UZ, received: 0 });
    // A second press changes nothing.
    await expect(voice.download()).resolves.toBe(false);
    expect(last().file).toBe(VOICE_DETECTOR);
    last().onProgress(DETECTOR / 2);
    expect(files()).toMatchObject({ received: DETECTOR / 2 });
    last().land();
    await settle();

    expect(last().file).toBe(MODEL_FILES.uz);
    last().onProgress(UZ / 2);
    expect(files()).toMatchObject({ received: DETECTOR + UZ / 2 });
    // Steps that nobody would see are left out.
    last().onProgress(UZ / 2 + 1000);
    expect(files()).toMatchObject({ received: DETECTOR + UZ / 2 });
    // The next source starts from the beginning.
    last().onProgress(0);
    expect(files()).toMatchObject({ received: DETECTOR });
    // One source sends a few bytes more.
    last().onProgress(UZ + 20);
    expect(files()).toMatchObject({ received: DETECTOR + UZ });
    last().land();
    await expect(ready).resolves.toBe(true);
    expect(files()).toEqual({ state: 'ready', size: DETECTOR + UZ });
    expect(fetches).toHaveLength(2);
    await expect(voice.download()).resolves.toBe(false);
  });

  it('goes on after a download that failed', async () => {
    const { voice, files, last } = setup();
    await settle();
    const first = voice.download();
    last().land();
    await settle();
    last().fail(new DownloadError('space'));
    await expect(first).resolves.toBe(false);
    // Only what is still missing counts.
    expect(files()).toEqual({ state: 'failed', size: UZ, reason: 'space' });

    const second = voice.download();
    last().fail(new Error('Something unknown'));
    await expect(second).resolves.toBe(false);
    expect(files()).toEqual({ state: 'failed', size: UZ, reason: 'connection' });

    const third = voice.download();
    last().land();
    await expect(third).resolves.toBe(true);
    expect(files()).toEqual({ state: 'ready', size: DETECTOR + UZ });
  });

  it('cancels a download, and keeps the files that came', async () => {
    const { voice, files, last } = setup();
    await settle();
    const ready = voice.download();
    last().land();
    await settle();
    const { signal, onProgress } = last();
    voice.cancelDownload();
    expect(signal.aborted).toBe(true);
    onProgress(UZ);
    await expect(ready).resolves.toBe(false);
    await settle();
    expect(files()).toEqual({ state: 'missing', size: UZ });
  });

  it('removes the models', async () => {
    const { voice, files, device, stop } = setup({ kept: all });
    await settle();
    expect(files()).toEqual({ state: 'ready', size: DETECTOR + UZ });
    await voice.remove();
    expect(files()).toEqual({ state: 'missing', size: DETECTOR + UZ });
    expect(device.size).toBe(0);
    // What is in memory goes too.
    expect(stop).toHaveBeenCalledOnce();
  });

  it('follows the learner to other languages', async () => {
    const { files, setLanguages, device, voice, last } = setup({ kept: all });
    await settle();
    setLanguages(['uz', 'ru', 'de']);
    await settle();
    expect(files()).toEqual({ state: 'missing', size: DE });
    // What is there stays until the rest has come.
    expect(device.size).toBe(2);
    const ready = voice.download();
    last().land();
    await ready;
    expect(files()).toEqual({ state: 'ready', size: DETECTOR + UZ + DE });

    // The same models hear these.
    setLanguages(['uz', 'de', 'fr']);
    await settle();
    expect(files()).toMatchObject({ state: 'ready' });
    setLanguages(['uz']);
    await settle();
    expect(files()).toEqual({ state: 'ready', size: DETECTOR + UZ });
    expect([...device]).toEqual(all);
  });

  it('drops a download for languages that the learner has left', async () => {
    const { voice, files, setLanguages, last } = setup();
    await settle();
    const ready = voice.download();
    const { signal } = last();
    setLanguages(['de']);
    expect(signal.aborted).toBe(true);
    await expect(ready).resolves.toBe(false);
    await settle();
    expect(files()).toMatchObject({ state: 'missing' });
    expect(files()).not.toMatchObject({ size: DETECTOR + UZ });
  });

  it('listens with the ears for what may be spoken', async () => {
    const { voice, listenings, setLanguages, host } = setup({ kept: all });
    await settle();
    const heardWith = () => listenings.at(-1)?.ears.map(({ mode }: Ear) => mode);
    voice.listen({ languages: ['en', 'uz', 'ru'], ...on });
    expect(heardWith()).toEqual(['uz-Latin-Russian']);

    // There is one microphone.
    voice.listen({ languages: ['en'], ...on });
    expect(listenings[0]?.finish).toHaveBeenCalledOnce();
    expect(heardWith()).toEqual(['en']);

    host.missingFiles.mockResolvedValue([VOICE_DETECTOR, MODEL_FILES['fr-de']]);
    setLanguages(['uz', 'de']);
    voice.listen({ languages: ['en', 'uz', 'de'], ...on });
    expect(heardWith()).toEqual(['uz-Latn', 'de']);
  });

  it('hears English and the languages of the learner', () => {
    const { voice, setLanguages } = setup();
    const heard = () => ['en', 'uz', 'de', 'xx'].filter(voice.hears);
    expect(heard()).toEqual(['en', 'uz']);
    setLanguages(['de']);
    expect(heard()).toEqual(['en', 'de']);
  });

  it('tells when it knows what this device has', async () => {
    const { voice, files, setLanguages } = setup({ kept: all });
    expect(files()).toEqual({ state: 'checking' });
    await voice.whenChecked();
    expect(files()).toMatchObject({ state: 'ready' });
    setLanguages(['uz', 'ru', 'de']);
    expect(files()).toEqual({ state: 'checking' });
    await voice.whenChecked();
    expect(files()).toMatchObject({ state: 'missing' });
  });

  it('tells when this device has the models', async () => {
    const { voice, last } = setup();
    const ready = vi.fn();
    void voice.whenReady().then(ready);
    await settle();
    void voice.download();
    last().land();
    await settle();
    expect(ready).not.toHaveBeenCalled();
    last().land();
    await settle();
    expect(ready).toHaveBeenCalledOnce();

    // Whoever asks now need not wait, until they are removed.
    await voice.whenReady();
    await voice.remove();
    void voice.whenReady().then(ready);
    await settle();
    expect(ready).toHaveBeenCalledOnce();
  });

  it('looks again at what is there when listening fails', async () => {
    const { voice, files, listenings, device } = setup({ kept: all });
    await settle();
    voice.listen({ languages: ['en'], ...on });
    // The browser made room.
    device.clear();
    listenings[0]?.fail(new Error('Not on this device'));
    await settle();
    expect(files()).toEqual({ state: 'missing', size: DETECTOR + UZ });
  });

  it('takes what it cannot look at for missing', async () => {
    const { voice, files, host } = setup({ kept: all });
    host.missingFiles.mockRejectedValue(new Error('No storage'));
    await voice.remove();
    expect(files()).toEqual({ state: 'missing', size: DETECTOR + UZ });
  });

  it('stops everything with the app', async () => {
    const { voice, last, dispose, stop } = setup();
    await settle();
    void voice.download();
    dispose();
    expect(last().signal.aborted).toBe(true);
    expect(stop).toHaveBeenCalled();
  });

  it('does nothing where the browser cannot do it', async () => {
    const { voice, host, files } = setup({ supported: false });
    await settle();
    expect(voice.supported).toBe(false);
    expect(files()).toEqual({ state: 'checking' });
    expect(host.missingFiles).not.toHaveBeenCalled();
  });
});
