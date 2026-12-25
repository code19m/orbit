import { fileURLToPath } from 'node:url';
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

/** A file as its sources send it. The app checks that it is the one it expects. */
async function zipped(file: VoiceFile): Promise<Buffer> {
  const response = await fetch(`${SOURCES[1]}${file.name}.gz`);
  if (!response.ok) throw new Error(`${response.url} answered ${response.status}`);
  return Buffer.from(await response.arrayBuffer());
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
