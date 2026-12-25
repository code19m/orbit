import { DownloadError } from './errors';
import { SOURCES, type VoiceFile } from './models';

/** Where this device keeps the files of voice input, unpacked and checked. */
const CACHE = 'orbit-voice';

/** A file is kept under its hash, so another version of it is another file. */
const addressOf = (file: VoiceFile) => `/voice/${file.sha256}`;

/** A source that sends nothing for this long has failed. */
const STALLED_MS = 20_000;

/** The browser's Cache Storage; tests pass a fake. */
export type FileStorage = Pick<CacheStorage, 'open'>;

/** Those of these files that this device does not have. */
export async function missingFiles(
  files: readonly VoiceFile[],
  storage: FileStorage = caches,
): Promise<VoiceFile[]> {
  const cache = await storage.open(CACHE);
  const kept = await Promise.all(files.map((file) => cache.match(addressOf(file))));
  return files.filter((_, i) => kept[i] === undefined);
}

/** The bytes of a kept file, piece by piece. Throws when the device does not have it. */
export async function* readFile(
  file: VoiceFile,
  storage: FileStorage = caches,
): AsyncGenerator<Uint8Array> {
  const cache = await storage.open(CACHE);
  const response = await cache.match(addressOf(file));
  if (!response?.body) throw new Error(`Not on this device: ${file.name}`);
  yield* pieces(response.body);
}

/** Not every browser goes through a stream with `for await`: Safari 26 and Chrome 123 do not. */
async function* pieces(stream: ReadableStream<Uint8Array>): AsyncGenerator<Uint8Array> {
  const reader = stream.getReader();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return;
    yield value;
  }
}

/** Removes every kept file but these. */
export async function keepOnly(
  files: readonly VoiceFile[],
  storage: FileStorage = caches,
): Promise<void> {
  const cache = await storage.open(CACHE);
  const wanted = files.map(addressOf);
  const kept = await cache.keys();
  const rest = kept.filter(({ url }) => !wanted.includes(new URL(url).pathname));
  await Promise.all(rest.map((request) => cache.delete(request)));
}

export interface DownloadOptions {
  readonly signal: AbortSignal;
  /** The bytes that came so far. It starts again when another source is tried. */
  readonly onProgress: (received: number) => void;
  readonly storage?: FileStorage;
  readonly fetch?: typeof globalThis.fetch;
}

/**
 * Downloads a file and keeps it on this device. A source that fails, or sends other bytes than
 * expected, makes way for the next. Rejects with {@link DownloadError}, or with the reason of
 * `signal` once that is aborted.
 */
export async function fetchFile(file: VoiceFile, options: DownloadOptions): Promise<void> {
  const { signal, storage = caches } = options;
  let bytes: Uint8Array<ArrayBuffer> | undefined;
  let cause: unknown;
  for (const source of SOURCES) {
    try {
      bytes = await receive(`${source}${file.name}.gz`, file, options);
      break;
    } catch (error) {
      signal.throwIfAborted();
      cause = error;
      console.warn(`${file.name} did not come from ${new URL(source).host}`, error);
    }
  }
  if (!bytes) throw new DownloadError('connection', { cause });
  signal.throwIfAborted();
  try {
    const cache = await storage.open(CACHE);
    await cache.put(addressOf(file), new Response(bytes));
  } catch (error) {
    throw new DownloadError('space', { cause: error });
  }
}

/** A file from one source, unpacked. Throws unless it is the one that is wanted. */
async function receive(
  url: string,
  file: VoiceFile,
  { signal, onProgress, fetch = globalThis.fetch }: DownloadOptions,
): Promise<Uint8Array<ArrayBuffer>> {
  const stalled = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const alive = () => {
    clearTimeout(timer);
    timer = setTimeout(() => stalled.abort(new Error('It sends nothing')), STALLED_MS);
  };
  alive();
  try {
    const response = await fetch(url, {
      signal: AbortSignal.any([signal, stalled.signal]),
      // The source learns which site asks, and no more. The browser keeps no second copy.
      credentials: 'omit',
      referrerPolicy: 'no-referrer',
      cache: 'no-store',
    });
    if (!response.ok || !response.body) throw new Error(`Answered ${response.status}`);
    let received = 0;
    const counted = new TransformStream<Uint8Array<ArrayBuffer>, Uint8Array<ArrayBuffer>>({
      transform(piece, controller) {
        alive();
        received += piece.length;
        onProgress(received);
        controller.enqueue(piece);
      },
    });
    const unpacked = response.body
      .pipeThrough(counted)
      .pipeThrough(new DecompressionStream('gzip'));
    const bytes = new Uint8Array(file.bytes);
    let at = 0;
    for await (const piece of pieces(unpacked)) {
      if (at + piece.length > bytes.length) throw new Error('It is too long');
      bytes.set(piece, at);
      at += piece.length;
    }
    if (at < bytes.length) throw new Error('It is too short');
    const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
    const sha256 = Array.from(hash, (byte) => byte.toString(16).padStart(2, '0')).join('');
    if (sha256 !== file.sha256) throw new Error('It holds something else');
    return bytes;
  } finally {
    clearTimeout(timer);
  }
}
