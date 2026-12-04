import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { type Draft, LEASE_MS, NEW_DRAFT } from '~/domain/draft';
import { type AiClient, AiError, type DraftRequest } from './client';
import { createFakeClient } from './fake';
import { createDraftWorker, type DraftJob, type DraftStore, STORE_RETRY_MS } from './worker';

const START = new Date('2026-06-01T09:00:00Z');

let ids = 0;
function job(id: string, minute: number, draft: Partial<Draft> = {}): DraftJob {
  return {
    id,
    text: `text ${id}`,
    context: {},
    kind: null,
    createdAt: new Date(START.getTime() + minute * 60_000),
    draft: { ...NEW_DRAFT, ...draft },
  };
}

/** A store that grants every claim unless told otherwise, and records each call. */
function store(claim: (itemId: string) => Promise<unknown> = async () => ({})) {
  const calls: string[] = [];
  const fake: DraftStore = {
    claim: vi.fn(async (itemId: string) => {
      calls.push(`claim ${itemId}`);
      return claim(itemId);
    }),
    complete: vi.fn(async (itemId: string) => {
      calls.push(`complete ${itemId}`);
      return true;
    }),
    fail: vi.fn(async (itemId: string, _claimId: string, error: string) => {
      calls.push(`fail ${itemId} ${error}`);
      return true;
    }),
  };
  return { fake, calls };
}

/** An AI whose drafts finish only when the test says so. */
function controlledAi() {
  const pending = new Map<string, { resolve: () => void; reject: (error: unknown) => void }>();
  const requests: DraftRequest[] = [];
  const signals = new Map<string, AbortSignal>();
  const real = createFakeClient();
  const ai: AiClient = {
    ...real,
    draft: (request, options) =>
      new Promise((resolve, reject) => {
        requests.push(request);
        if (options?.signal) signals.set(request.text, options.signal);
        options?.signal?.addEventListener('abort', () =>
          reject(new DOMException('Aborted', 'AbortError')),
        );
        pending.set(request.text, {
          resolve: () => resolve(real.draft(request)),
          reject,
        });
      }),
  };
  return { ai, pending, requests, signals };
}

function setup(
  options: { claim?: (itemId: string) => Promise<unknown>; online?: () => boolean } = {},
) {
  const { fake, calls } = store(options.claim);
  const control = controlledAi();
  const errors: unknown[] = [];
  const worker = createDraftWorker({
    store: fake,
    ai: control.ai,
    context: () => ({ languages: ['uz'], aboutMe: 'A developer', topics: ['Work'] }),
    now: () => new Date(),
    newId: () => `claim-${++ids}`,
    setTimer: (run, ms) => {
      const timer = setTimeout(run, ms);
      return () => clearTimeout(timer);
    },
    ...(options.online ? { online: options.online } : {}),
    onError: (error) => errors.push(error),
  });
  return { worker, store: fake, calls, errors, ...control };
}

const settle = () => vi.advanceTimersByTimeAsync(0);

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(START);
});
afterEach(() => {
  vi.useRealTimers();
});

describe('createDraftWorker', () => {
  it('drafts the oldest items first, two at a time', async () => {
    const { worker, calls, pending } = setup();

    worker.update([job('c', 3), job('a', 1), job('b', 2)]);
    await settle();
    expect(calls).toEqual(['claim a', 'claim b']);

    pending.get('text a')?.resolve();
    await settle();
    expect(calls).toEqual(['claim a', 'claim b', 'complete a', 'claim c']);
  });

  it('drafts with the learner context and stores the provenance', async () => {
    const { worker, store, requests, pending, ai } = setup();

    worker.update([{ ...job('a', 1), kind: 'vocab', context: { sentence: 'In context.' } }]);
    await settle();
    pending.get('text a')?.resolve();
    await settle();

    expect(requests[0]).toEqual({
      languages: ['uz'],
      aboutMe: 'A developer',
      topics: ['Work'],
      text: 'text a',
      context: { sentence: 'In context.' },
      kind: 'vocab',
    });
    expect(store.complete).toHaveBeenCalledWith(
      'a',
      expect.any(String),
      expect.objectContaining({ kind: 'vocab' }),
      { model: ai.model, promptVersion: ai.promptVersion },
      expect.any(Date),
    );
  });

  it('records why an attempt failed, with the same claim', async () => {
    const { worker, store, calls, pending } = setup();

    worker.update([job('a', 1), job('b', 2)]);
    await settle();
    pending.get('text a')?.reject(new AiError('quota'));
    pending.get('text b')?.reject(new Error('Something odd'));
    await settle();

    expect(calls).toContain('fail a quota');
    expect(calls).toContain('fail b failed');
    const claimId = vi.mocked(store.claim).mock.calls[0]?.[1];
    expect(vi.mocked(store.fail).mock.calls[0]?.[1]).toBe(claimId);
  });

  it('does not draft an item the server would not let it claim', async () => {
    const { worker, calls, requests } = setup({ claim: async () => null });
    const items = [job('a', 1)];

    worker.update(items);
    await settle();
    worker.update(items);
    await settle();

    expect(requests).toEqual([]);
    expect(calls).toEqual(['claim a']);
  });

  it('tries again when a new snapshot of the item arrives', async () => {
    const { worker, calls } = setup({ claim: async () => null });

    worker.update([job('a', 1)]);
    await settle();
    worker.update([job('a', 1)]);
    await settle();

    expect(calls).toEqual(['claim a', 'claim a']);
  });

  it('skips drafts that are done, waiting for a retry, or held by another device', async () => {
    const { worker, calls } = setup();
    const later = new Date(START.getTime() + 30_000);

    worker.update([
      job('ready', 1, { state: 'ready' }),
      job('waiting', 2, { state: 'failed', attempts: 1, retryAt: later }),
      job('held', 3, { state: 'generating', attempts: 1, leaseUntil: later }),
      job('given-up', 4, { state: 'failed', attempts: 3, retryAt: null }),
    ]);
    await settle();

    expect(calls).toEqual([]);
  });

  it('wakes up when a retry is due', async () => {
    const { worker, calls } = setup();
    const retryAt = new Date(START.getTime() + 30_000);

    worker.update([job('a', 1, { state: 'failed', attempts: 1, retryAt })]);
    await vi.advanceTimersByTimeAsync(29_999);
    expect(calls).toEqual([]);

    await vi.advanceTimersByTimeAsync(1);
    expect(calls).toEqual(['claim a']);
  });

  it('takes over a draft when the other device lets its lease run out', async () => {
    const { worker, calls } = setup();
    const leaseUntil = new Date(START.getTime() + LEASE_MS);

    worker.update([job('a', 1, { state: 'generating', attempts: 1, leaseUntil })]);
    await vi.advanceTimersByTimeAsync(LEASE_MS);

    expect(calls).toEqual(['claim a']);
  });

  it('starts nothing while offline', async () => {
    let online = false;
    const { worker, calls } = setup({ online: () => online });

    worker.update([job('a', 1)]);
    await settle();
    expect(calls).toEqual([]);

    online = true;
    worker.update([job('a', 1)]);
    await settle();
    expect(calls).toEqual(['claim a']);
  });

  it('cancels the draft of an item that left the Inbox, and stores nothing', async () => {
    const { worker, calls, signals } = setup();

    worker.update([job('a', 1)]);
    await settle();
    worker.update([]);
    await settle();

    expect(signals.get('text a')?.aborted).toBe(true);
    expect(calls).toEqual(['claim a']);
  });

  it('pauses an item after a storage error, then tries it again', async () => {
    let attempt = 0;
    const { worker, calls, errors } = setup({
      claim: async () => {
        attempt += 1;
        if (attempt === 1) throw new Error('unavailable');
        return {};
      },
    });

    worker.update([job('a', 1)]);
    await settle();
    expect(errors).toHaveLength(1);

    await vi.advanceTimersByTimeAsync(STORE_RETRY_MS - 1);
    expect(calls).toEqual(['claim a']);
    await vi.advanceTimersByTimeAsync(1);
    expect(calls).toEqual(['claim a', 'claim a']);
  });

  it('stops: cancels running drafts and timers, and writes nothing more', async () => {
    const { worker, calls, signals } = setup();
    const retryAt = new Date(START.getTime() + 30_000);

    worker.update([job('a', 1), job('b', 2, { state: 'failed', attempts: 1, retryAt })]);
    await settle();
    worker.stop();
    await vi.advanceTimersByTimeAsync(60_000);
    worker.update([job('c', 3)]);
    await settle();

    expect(signals.get('text a')?.aborted).toBe(true);
    expect(calls).toEqual(['claim a']);
  });
});
