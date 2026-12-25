import type { Ear, VoiceModel } from '~/domain/voice';
import plainUrl from '../../../engine/dist/engine.wasm?url';
import relaxedUrl from '../../../engine/dist/engine-relaxed.wasm?url';
import wordsUrl from '../../../engine/dist/words.txt?url';
import { type EngineFile, type SpeechModel, startEngine } from './engine';
import { readFile } from './files';
import { serve } from './hearing';
import { MODEL_FILES, VOICE_DETECTOR, type VoiceFile } from './models';
import { hasRelaxedSimd } from './support';

/**
 * The thread that hears. A page asks for one listening with the ears it wants and a port, which
 * then carries the audio in and the words out. The models stay loaded for the next one, until
 * the page ends this worker.
 */

const get = async (url: string): Promise<ArrayBuffer> => {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`Answered ${response.status}: ${url}`);
  return response.arrayBuffer();
};

const open = (file: VoiceFile): EngineFile => ({ bytes: file.bytes, pieces: readFile(file) });

const engine = get(hasRelaxedSimd() ? relaxedUrl : plainUrl)
  .then((wasm) => WebAssembly.compile(wasm))
  .then((module) => startEngine(module));
const words = get(wordsUrl).then((bytes) => new Uint8Array(bytes));
const models = new Map<VoiceModel, Promise<SpeechModel>>();

function load(name: VoiceModel): Promise<SpeechModel> {
  const model =
    models.get(name) ??
    Promise.all([engine, words]).then(([{ load }, list]) =>
      load(open(MODEL_FILES[name]), open(VOICE_DETECTOR), list),
    );
  models.set(name, model);
  return model;
}

self.addEventListener('message', (event: MessageEvent<readonly Ear[]>) => {
  // Only the page that started this worker can reach it: browsers name no origin then.
  if (event.origin !== '' && event.origin !== self.location.origin) return;
  void serve(event.ports[0] as MessagePort, event.data, load);
});
