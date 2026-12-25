import { createHash } from 'node:crypto';
import { gzipSync } from 'node:zlib';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DownloadError } from './errors';
import { type FileStorage, fetchFile, keepOnly, missingFiles, readFile } from './files';
import { SOURCES, type VoiceFile } from './models';

/** A file and what the sources send for it. */
function made(name: string, content = `the ${name} model`.repeat(1000)) {
  const bytes = new TextEncoder().encode(content);
  const zipped = new Uint8Array(gzipSync(bytes));
  const sha256 = createHash('sha256').update(bytes).digest('hex');
  const file: VoiceFile = { name, download: zipped.length, bytes: bytes.length, sha256 };
  return { file, bytes, zipped };
}

/** The browser's Cache Storage, in memory. */
function memoryStorage() {
  const kept = new Map<string, Uint8Array<ArrayBuffer>>();
  let full = false;
  const cache = {
    match: async (path: string) => (kept.has(path) ? new Response(kept.get(path)) : undefined),
    put: async (path: string, response: Response) => {
      if (full) throw new DOMException('No room', 'QuotaExceededError');
      kept.set(path, new Uint8Array(await response.arrayBuffer()));
    },
    keys: async () => [...kept.keys()].map((path) => ({ url: `https://orbit.test${path}` })),
    delete: async ({ url }: { url: string }) => kept.delete(new URL(url).pathname),
  };
  const storage = { open: async () => cache } as unknown as FileStorage;
  return {
    storage,
    kept,
    fill: () => {
      full = true;
    },
  };
}

const uz = made('uz.tzf');
const vad = made('silero_vad.onnx');

/** Sources that send what `answer` gives, one after the other. */
const answers = (...given: (Response | Error)[]) =>
  vi.fn(async (_url: string | URL | Request, _init?: RequestInit) => {
    const answer = given.shift();
    if (answer instanceof Response) return answer;
    throw answer ?? new Error('Nothing left to answer');
  });

/** In pieces, as the network sends it. */
const sent = (bytes: Uint8Array, size = 64) =>
  new Response(
    new ReadableStream({
      start(controller) {
        for (let at = 0; at < bytes.length; at += size) {
          controller.enqueue(bytes.slice(at, at + size));
        }
        controller.close();
      },
    }),
  );

async function all(pieces: AsyncIterable<Uint8Array>): Promise<string> {
  const chunks: Uint8Array[] = [];
  for await (const piece of pieces) chunks.push(piece);
  return Buffer.concat(chunks).toString();
}

const options = () => ({ signal: new AbortController().signal, onProgress: vi.fn() });

beforeEach(() => {
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('fetchFile', () => {
  it('downloads a file, unpacks it and keeps it', async () => {
    const { storage } = memoryStorage();
    const fetch = answers(sent(uz.zipped));
    const { onProgress, signal } = options();
    expect(await missingFiles([uz.file], storage)).toEqual([uz.file]);

    await fetchFile(uz.file, { signal, onProgress, storage, fetch });
    expect(fetch.mock.calls[0]?.[0]).toBe(`${SOURCES[0]}uz.tzf.gz`);
    // The source learns nothing about the learner.
    expect(fetch.mock.calls[0]?.[1]).toMatchObject({
      credentials: 'omit',
      referrerPolicy: 'no-referrer',
    });
    expect(onProgress.mock.lastCall).toEqual([uz.zipped.length]);
    expect(await missingFiles([uz.file, vad.file], storage)).toEqual([vad.file]);
    expect(await all(readFile(uz.file, storage))).toBe(Buffer.from(uz.bytes).toString());
  });

  it.each([
    ['cannot be reached', new TypeError('Failed to fetch')],
    ['does not have it', new Response('Not found', { status: 404 })],
    ['sends something else', sent(vad.zipped)],
    ['sends too little', sent(made('uz.tzf', 'the').zipped)],
    [
      'sends the right size with other bytes',
      sent(made('uz.tzf', 'x'.repeat(uz.bytes.length)).zipped),
    ],
    ['sends what is no gzip', sent(uz.bytes)],
    ['breaks off', sent(uz.zipped.slice(0, -9))],
  ])('goes to the next source when the first %s', async (_, first) => {
    const { storage, kept } = memoryStorage();
    const fetch = answers(first, sent(uz.zipped));
    await fetchFile(uz.file, { ...options(), storage, fetch });
    expect(fetch.mock.calls.map(([url]) => url)).toEqual(
      SOURCES.map((source) => `${source}uz.tzf.gz`),
    );
    expect([...kept.values()]).toEqual([uz.bytes]);
  });

  it('goes to the next source when the first falls silent', async () => {
    vi.useFakeTimers();
    const { storage, kept } = memoryStorage();
    const silent = (_url: string | URL | Request, init?: RequestInit) =>
      new Promise<Response>((_, reject) => {
        init?.signal?.addEventListener('abort', () => reject(init.signal?.reason));
      });
    const fetch = vi.fn(silent).mockImplementationOnce(silent);
    fetch.mockResolvedValueOnce(sent(uz.zipped));
    const done = fetchFile(uz.file, { ...options(), storage, fetch });
    await vi.advanceTimersByTimeAsync(19_999);
    expect(fetch).toHaveBeenCalledOnce();
    await vi.advanceTimersByTimeAsync(1);
    vi.useRealTimers();
    await done;
    expect(kept.size).toBe(1);
  });

  it('fails when no source has it', async () => {
    const { storage, kept } = memoryStorage();
    const failed = fetchFile(uz.file, {
      ...options(),
      storage,
      fetch: answers(new TypeError('Failed to fetch'), new TypeError('Failed to fetch')),
    });
    await expect(failed).rejects.toEqual(new DownloadError('connection'));
    expect(kept.size).toBe(0);
  });

  it('says when the device has no room', async () => {
    const { storage, fill } = memoryStorage();
    fill();
    const failed = fetchFile(uz.file, { ...options(), storage, fetch: answers(sent(uz.zipped)) });
    await expect(failed).rejects.toMatchObject({ name: 'DownloadError', reason: 'space' });
  });

  it('stops when it is told to, and asks no other source', async () => {
    const { storage, kept } = memoryStorage();
    const controller = new AbortController();
    const fetch = vi.fn(async () => {
      controller.abort(new Error('Cancelled'));
      return sent(uz.zipped);
    });
    const { signal } = controller;
    const failed = fetchFile(uz.file, { ...options(), signal, storage, fetch });
    await expect(failed).rejects.toThrow('Cancelled');
    expect(fetch).toHaveBeenCalledOnce();
    expect(kept.size).toBe(0);
  });
});

describe('readFile', () => {
  it('throws for a file that is not there', async () => {
    const { storage } = memoryStorage();
    await expect(all(readFile(uz.file, storage))).rejects.toThrow('Not on this device: uz.tzf');
  });
});

describe('keepOnly', () => {
  it('removes every other file', async () => {
    const { storage } = memoryStorage();
    for (const { file, zipped } of [uz, vad]) {
      await fetchFile(file, { ...options(), storage, fetch: answers(sent(zipped)) });
    }
    await keepOnly([vad.file], storage);
    expect(await missingFiles([uz.file, vad.file], storage)).toEqual([uz.file]);
    await keepOnly([], storage);
    expect(await missingFiles([vad.file], storage)).toEqual([vad.file]);
  });
});
