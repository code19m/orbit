import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { type Draft, LEASE_MS, NEW_DRAFT } from '~/domain/draft';
import { type AiClient, AiError, type DraftRequest } from './client';
import { createFakeClient } from './fake';
import {
  createDraftWorker,
  type DraftContext,
  type DraftJob,
  type DraftStore,
  RETRY_AFTER_MS,
} from './worker';

const START = new Date('2026-06-01T09:00:00Z');
const [FIRST_PAUSE, SECOND_PAUSE] = RETRY_AFTER_MS;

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

/**
 * An AI whose drafts finish only when the test says so. By default a draft rejects when it is
 * cancelled, like the SDK; `ignoreAbort` makes it finish anyway, like a reply already in flight.
 */
function controlledAi(ignoreAbort = false) {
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
        if (!ignoreAbort) {
          options?.signal?.addEventListener('abort', () =>
            reject(new DOMException('Aborted', 'AbortError')),
          );
        }
        pending.set(request.text, { resolve: () => resolve(real.draft(request)), reject });
      }),
  };
  return { ai, pending, requests, signals };
}

interface SetupOptions {
  claim?: (itemId: string) => Promise<unknown>;
  online?: () => boolean;
  context?: () => DraftContext;
  ignoreAbort?: boolean;
}

function setup(options: SetupOptions = {}) {
  const { fake, calls } = store(options.claim);
  const control = controlledAi(options.ignoreAbort);
  const errors: unknown[] = [];
  const timers: number[] = [];
  const worker = createDraftWorker({
    store: fake,
    ai: control.ai,
    context:
      options.context ?? (() => ({ languages: ['uz'], aboutMe: 'A developer', topics: ['Work'] })),
    now: () => new Date(),
    newId: () => `claim-${++ids}`,
    setTimer: (run, ms) => {
      timers.push(ms);
      const timer = setTimeout(run, ms);
      return () => clearTimeout(timer);
    },
    ...(options.online ? { online: options.online } : {}),
    onError: (error) => errors.push(error),
  });
  return { worker, store: fake, calls, errors, timers, ...control };
}

const settle = () => vi.advanceTimersByTimeAsync(0);
const later = (ms: number) => new Date(START.getTime() + ms);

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

  it('drafts with the learner context and stores the result under its own claim', async () => {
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
    const claimId = vi.mocked(store.claim).mock.calls[0]?.[1];
    expect(store.complete).toHaveBeenCalledWith(
      'a',
      claimId,
      expect.objectContaining({ kind: 'vocab' }),
      { model: ai.model, promptVersion: ai.promptVersion },
      expect.any(Date),
    );
  });

  it('records why an attempt failed, under its own claim', async () => {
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

  it('tries a refused claim again after a pause, as the server may not have the capture yet', async () => {
    let refuse = true;
    const { worker, calls, requests } = setup({ claim: async () => (refuse ? null : {}) });

    worker.update([job('a', 1)]);
    await settle();
    expect(requests).toEqual([]);

    refuse = false;
    worker.update([job('a', 1)]);
    await vi.advanceTimersByTimeAsync(FIRST_PAUSE - 1);
    expect(calls).toEqual(['claim a']);
    await vi.advanceTimersByTimeAsync(1);
    expect(calls).toEqual(['claim a', 'claim a']);
  });

  it('waits longer each time the same state is refused again', async () => {
    const { worker, calls } = setup({ claim: async () => null });

    worker.update([job('a', 1)]);
    await vi.advanceTimersByTimeAsync(FIRST_PAUSE);
    expect(calls).toHaveLength(2);

    await vi.advanceTimersByTimeAsync(SECOND_PAUSE - 1);
    expect(calls).toHaveLength(2);
    await vi.advanceTimersByTimeAsync(1);
    expect(calls).toHaveLength(3);
  });

  it('tries at once when a snapshot shows the stored draft changed', async () => {
    const { worker, calls } = setup({ claim: async () => null });

    worker.update([job('a', 1)]);
    await settle();
    worker.update([job('a', 1, { state: 'failed', attempts: 1, retryAt: START })]);
    await settle();

    expect(calls).toEqual(['claim a', 'claim a']);
  });

  it('does not draft a finished item again while its snapshot is on its way', async () => {
    const { worker, calls, pending } = setup();

    worker.update([job('a', 1)]);
    await settle();
    pending.get('text a')?.resolve();
    await settle();
    worker.update([job('a', 1)]);
    await settle();

    expect(calls).toEqual(['claim a', 'complete a']);
  });

  it('skips drafts that are done, waiting for a retry, or held by another device', async () => {
    const { worker, calls } = setup();

    worker.update([
      job('ready', 1, { state: 'ready' }),
      job('waiting', 2, { state: 'failed', attempts: 1, retryAt: later(30_000) }),
      job('held', 3, { state: 'generating', attempts: 1, leaseUntil: later(30_000) }),
      job('given-up', 4, { state: 'failed', attempts: 3, retryAt: null }),
    ]);
    await settle();

    expect(calls).toEqual([]);
  });

  it('wakes up when a retry is due', async () => {
    const { worker, calls } = setup();

    worker.update([job('a', 1, { state: 'failed', attempts: 1, retryAt: later(30_000) })]);
    await vi.advanceTimersByTimeAsync(29_999);
    expect(calls).toEqual([]);

    await vi.advanceTimersByTimeAsync(1);
    expect(calls).toEqual(['claim a']);
  });

  it('takes over a draft when the other device lets its lease run out', async () => {
    const { worker, calls } = setup();

    worker.update([job('a', 1, { state: 'generating', attempts: 1, leaseUntil: later(LEASE_MS) })]);
    await vi.advanceTimersByTimeAsync(LEASE_MS);

    expect(calls).toEqual(['claim a']);
  });

  it('never sets a timer longer than an hour, so a far-off retry cannot overflow it', async () => {
    const { worker, timers } = setup();
    const farOff = later(40 * 24 * 3_600_000);

    worker.update([job('a', 1, { state: 'failed', attempts: 1, retryAt: farOff })]);
    await vi.advanceTimersByTimeAsync(10);

    expect(timers).toEqual([3_600_000]);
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

  it('cancels a draft the learner restarted with an edit, then drafts the new text', async () => {
    const { worker, calls, signals } = setup();

    worker.update([job('a', 1)]);
    await settle();
    // First the claim's own snapshot, then the learner's edit.
    const claimId = `claim-${ids}`;
    const claimed = { state: 'generating', attempts: 1, claimId, leaseUntil: later(LEASE_MS) };
    worker.update([job('a', 1, claimed as Partial<Draft>)]);
    await settle();
    expect(signals.get('text a')?.aborted).toBe(false);

    worker.update([{ ...job('a', 1), text: 'text a2' }]);
    await settle();

    expect(signals.get('text a')?.aborted).toBe(true);
    expect(calls).toEqual(['claim a', 'claim a']);
  });

  it('keeps drafting while snapshots still show the state from before its claim', async () => {
    const { worker, signals } = setup();
    const expired: Partial<Draft> = {
      state: 'generating',
      attempts: 1,
      claimId: 'other-device',
      leaseUntil: START,
    };

    worker.update([job('a', 1, expired)]);
    await settle();
    worker.update([job('a', 1, expired), job('b', 2, { state: 'ready' })]);
    await settle();

    expect(signals.get('text a')?.aborted).toBe(false);
  });

  it('stores nothing when it is stopped while the reply is already in flight', async () => {
    const { worker, calls, pending } = setup({ ignoreAbort: true });

    worker.update([job('a', 1)]);
    await settle();
    worker.stop();
    pending.get('text a')?.resolve();
    await settle();

    expect(calls).toEqual(['claim a']);
  });

  it('does not ask the AI when it is stopped while the claim is in flight', async () => {
    let grant: (value: unknown) => void = () => {};
    const { worker, requests } = setup({
      claim: () =>
        new Promise((resolve) => {
          grant = resolve;
        }),
    });

    worker.update([job('a', 1)]);
    await settle();
    worker.stop();
    grant({});
    await settle();

    expect(requests).toEqual([]);
  });

  it('does not claim while the learner context cannot be read', async () => {
    let ready = false;
    const { worker, calls, errors } = setup({
      context: () => {
        if (!ready) throw new Error('Settings are loading.');
        return { languages: [], aboutMe: '', topics: [] };
      },
    });

    worker.update([job('a', 1)]);
    await settle();
    expect(calls).toEqual([]);
    expect(errors).toHaveLength(1);

    ready = true;
    await vi.advanceTimersByTimeAsync(FIRST_PAUSE);
    expect(calls).toEqual(['claim a']);
  });

  it('reports a storage error and tries the item again later', async () => {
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

    await vi.advanceTimersByTimeAsync(FIRST_PAUSE);
    expect(calls).toEqual(['claim a', 'claim a']);
  });

  it('stops: cancels running drafts and timers, and writes nothing more', async () => {
    const { worker, calls, signals } = setup();

    worker.update([
      job('a', 1),
      job('b', 2, { state: 'failed', attempts: 1, retryAt: later(30_000) }),
    ]);
    await settle();
    worker.stop();
    await vi.advanceTimersByTimeAsync(60_000);
    worker.update([job('c', 3)]);
    await settle();

    expect(signals.get('text a')?.aborted).toBe(true);
    expect(calls).toEqual(['claim a']);
  });
});
