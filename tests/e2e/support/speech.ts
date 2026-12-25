import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { gunzipSync } from 'node:zlib';
import type { LaunchOptions, Page } from '@playwright/test';
import {
  MODEL_FILES,
  SOURCES,
  VOICE_DETECTOR,
  type VoiceFile,
} from '~/platform/speech-input/models';

/** English, Uzbek and Russian, a sentence each, and an "aah" (speech/README.md). */
const SPEECH = fileURLToPath(new URL('./speech/three-languages.wav', import.meta.url));

/** A browser whose microphone hears {@link SPEECH} from the start each time it opens, then silence. */
export const SPEAKING: LaunchOptions = {
  args: [
    // Playwright's small headless browser has no way to ask for the microphone, so it must not ask.
    '--use-fake-ui-for-media-stream',
    '--use-fake-device-for-media-stream',
    `--use-file-for-fake-audio-capture=${SPEECH}%noloop`,
  ],
};

/** The speech models stay here between runs. CI keeps the folder too (.github/workflows/ci.yml). */
const KEPT = fileURLToPath(new URL('../.voice-models/', import.meta.url));

/** A file as its sources send it. It is downloaded once, and kept when it is the one the app expects. */
async function zipped(file: VoiceFile): Promise<Buffer> {
  const path = `${KEPT}${file.sha256}.gz`;
  if (existsSync(path)) return readFile(path);
  const response = await fetch(`${SOURCES[1]}${file.name}.gz`);
  if (!response.ok) throw new Error(`${response.url} answered ${response.status}`);
  const bytes = Buffer.from(await response.arrayBuffer());
  const sha256 = createHash('sha256').update(gunzipSync(bytes)).digest('hex');
  if (sha256 !== file.sha256) throw new Error(`${response.url} holds something else`);
  await mkdir(KEPT, { recursive: true });
  // Another worker may want it at the same time: it sees the whole file or none.
  const part = `${path}.${process.pid}`;
  await writeFile(part, bytes);
  await rename(part, path);
  return bytes;
}

/** Answers for the sources of the speech model that hears English, Uzbek and Russian. */
export async function serveSpeechModel(page: Page): Promise<void> {
  for (const file of [VOICE_DETECTOR, MODEL_FILES.uz]) {
    const body = await zipped(file);
    for (const source of SOURCES) {
      await page.route(`${source}${file.name}.gz`, (route) =>
        route.fulfill({ body, headers: { 'access-control-allow-origin': '*' } }),
      );
    }
  }
}
