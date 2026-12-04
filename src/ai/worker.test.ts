import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { claim, type Draft, LEASE_MS, NEW_DRAFT, restart } from '~/domain/draft';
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
const [FIRST_PAUSE = 0, SECOND_PAUSE = 0] = RETRY_AFTER_MS;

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

const later = (ms: number) => new Date(START.getTime() + ms);

/**
 * An AI whose drafts finish only when the test says so. By default a draft rejects when it is
 * cancelled, like the SDK; `ignoreAbort` makes it finish anyway, like a reply already in flight.
 */
function controlledAi(ignoreAbort = false) {
  const pending = new Map<string, { resolve: () => void; reject: (error: unknown) => void }>();
  const requests: DraftRequest[] = [];
  const signals: AbortSignal[] = [];
  const real = createFakeClient();
  const ai: AiClient = {
    ...real,
    draft: (request, options) =>
      new Promise((resolve, reject) => {
        requests.push(request);
        if (options?.signal) signals.push(options.signal);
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
  /** Decides each claim; by default every claim is granted on the item the test last showed. */
  claim?: (itemId: string, stored: DraftJob | undefined) => Promise<DraftJob | null>;
  online?: () => boolean;
  context?: () => DraftContext;
  ignoreAbort?: boolean;
}

function setup(options: SetupOptions = {}) {
  const calls: string[] = [];
  const shown = new Map<string, DraftJob>();
  const grant = async (_itemId: string, stored: DraftJob | undefined) =>
    stored ? { ...stored, draft: claim(stored.draft, `claim-${ids}`, new Date()) } : null;
  const store: DraftStore = {
    claim: vi.fn(async (itemId: string) => {
      calls.push(`claim ${itemId}`);
      return (options.claim ?? grant)(itemId, shown.get(itemId));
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
  const control = controlledAi(options.ignoreAbort);
  const errors: unknown[] = [];
  const timers: number[] = [];
  const worker = createDraftWorker({
    store,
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
  /** Delivers a snapshot of the Inbox, as the listener would. */
  const show = (jobs: DraftJob[]) => {
    for (const each of jobs) shown.set(each.id, each);
    worker.update(jobs);
  };
  return { worker, show, store, calls, errors, timers, ...control };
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
    const { show, calls, pending } = setup();

    show([job('c', 3), job('a', 1), job('b', 2)]);
    await settle();
    expect(calls).toEqual(['claim a', 'claim b']);

    pending.get('text a')?.resolve();
    await settle();
    expect(calls).toEqual(['claim a', 'claim b', 'complete a', 'claim c']);
  });

  it('drafts with the learner context and stores the result under its own claim', async () => {
    const { show, store, requests, pending, ai } = setup();

    show([{ ...job('a', 1), kind: 'vocab', context: { sentence: 'In context.' } }]);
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

  it('drafts the text the claim read, when the local copy is behind', async () => {
    const edited = { ...job('a', 1), text: 'the edited text' };
    const { show, requests } = setup({
      claim: async () => ({ ...edited, draft: claim(restart(edited.draft), 'x', START) }),
    });

    show([job('a', 1)]);
    await settle();

    expect(requests[0]?.text).toBe('the edited text');
  });

  it('records why an attempt failed, under its own claim', async () => {
    const { show, store, calls, pending } = setup();

    show([job('a', 1), job('b', 2)]);
    await settle();
    pending.get('text a')?.reject(new AiError('quota'));
    pending.get('text b')?.reject(new Error('Something odd'));
    await settle();

    expect(calls).toContain('fail a quota');
    expect(calls).toContain('fail b failed');
    const claimId = vi.mocked(store.claim).mock.calls[0]?.[1];
    expect(vi.mocked(store.fail).mock.calls[0]?.[1]).toBe(claimId);
  });

  it('tries a refused claim again after a short pause, as the capture may still be on its way', async () => {
    let refuse = true;
    const { show, calls, requests } = setup({
      claim: async (_, stored) =>
        refuse || !stored ? null : { ...stored, draft: claim(stored.draft, 'x', START) },
    });

    show([job('a', 1)]);
    await settle();
    expect(requests).toEqual([]);

    refuse = false;
    await vi.advanceTimersByTimeAsync(FIRST_PAUSE - 1);
    expect(calls).toEqual(['claim a']);
    await vi.advanceTimersByTimeAsync(1);
    expect(calls).toEqual(['claim a', 'claim a']);
  });

  it('waits longer each time the same state is refused again, up to the longest pause', async () => {
    const { show, calls } = setup({ claim: async () => null });
    const claimsAfter = async (ms: number) => {
      await vi.advanceTimersByTimeAsync(ms);
      return calls.length;
    };

    show([job('a', 1)]);
    await settle();
    expect(await claimsAfter(FIRST_PAUSE)).toBe(2);
    expect(await claimsAfter(SECOND_PAUSE - 1)).toBe(2);
    expect(await claimsAfter(1)).toBe(3);

    const longest = RETRY_AFTER_MS[RETRY_AFTER_MS.length - 1] ?? 0;
    for (const pause of RETRY_AFTER_MS.slice(2)) await vi.advanceTimersByTimeAsync(pause);
    const before = calls.length;
    expect(await claimsAfter(longest - 1)).toBe(before);
    expect(await claimsAfter(1)).toBe(before + 1);
  });

  it.each([
    ['revision', { revision: 1 }],
    ['state', { state: 'pending' }],
    ['attempts', { attempts: 2 }],
    ['claim', { claimId: 'other' }],
    ['retry time', { retryAt: later(-1) }],
    ['lease', { leaseUntil: START }],
  ] as const)('tries a held item at once when its stored %s changes', async (_, change) => {
    const { show, calls } = setup({ claim: async () => null });
    const held: Partial<Draft> = { state: 'failed', attempts: 1, retryAt: START };

    show([job('a', 1, held)]);
    await settle();
    show([job('a', 1, { ...held, ...change } as Partial<Draft>)]);
    await settle();

    expect(calls).toEqual(['claim a', 'claim a']);
  });

  it('does not draft a finished item again while its snapshot is on its way', async () => {
    const { show, calls, pending } = setup();

    show([job('a', 1)]);
    await settle();
    pending.get('text a')?.resolve();
    await settle();
    show([job('a', 1)]);
    await settle();

    expect(calls).toEqual(['claim a', 'complete a']);
  });

  it('drafts again at once when the learner asks right after a draft finished', async () => {
    const { show, calls, pending } = setup();

    show([job('a', 1)]);
    await settle();
    pending.get('text a')?.resolve();
    await settle();
    show([job('a', 1, { state: 'ready', attempts: 1 })]);
    show([job('a', 1, restart({ ...NEW_DRAFT, state: 'ready', attempts: 1 }))]);
    await settle();

    expect(calls).toEqual(['claim a', 'complete a', 'claim a']);
  });

  it('sets no wake-up for a pause whose stored state has already moved on', async () => {
    const { show, timers } = setup({ claim: async () => null });

    show([job('a', 1)]);
    await settle();
    const before = timers.length;
    show([job('a', 1, { state: 'ready', attempts: 1 })]);
    await settle();

    expect(timers).toHaveLength(before);
  });

  it('does not draft the old text when an edit lands while the claim is in flight', async () => {
    let grant: (value: DraftJob) => void = () => {};
    const { show, requests } = setup({
      claim: (_, stored) =>
        requests.length === 0 && stored?.draft.revision === 0
          ? new Promise((resolve) => {
              grant = resolve;
            })
          : Promise.resolve(stored ? { ...stored, draft: claim(stored.draft, 'x', START) } : null),
    });

    show([job('a', 1)]);
    await settle();
    const edited = { ...job('a', 1, { revision: 1 }), text: 'text a2' };
    show([edited]);
    // The claim read the item just before the edit.
    grant({ ...job('a', 1), draft: claim(NEW_DRAFT, `claim-${ids}`, START) });
    await settle();

    expect(requests.map((request) => request.text)).toEqual(['text a2']);
  });

  it('tries a restarted item at once when its earlier claim was refused in flight', async () => {
    let refuse: (value: null) => void = () => {};
    const { show, calls } = setup({
      claim: (_, stored) =>
        stored?.draft.revision === 0
          ? new Promise((resolve) => {
              refuse = resolve;
            })
          : Promise.resolve(stored ? { ...stored, draft: claim(stored.draft, 'x', START) } : null),
    });

    show([job('a', 1)]);
    await settle();
    show([job('a', 1, { revision: 1 })]);
    refuse(null);
    await settle();

    expect(calls).toEqual(['claim a', 'claim a']);
  });

  it('skips drafts that are done, waiting for a retry, or held by another device', async () => {
    const { show, calls } = setup();

    show([
      job('ready', 1, { state: 'ready' }),
      job('waiting', 2, { state: 'failed', attempts: 1, retryAt: later(30_000) }),
      job('held', 3, { state: 'generating', attempts: 1, leaseUntil: later(30_000) }),
      job('given-up', 4, { state: 'failed', attempts: 3, retryAt: null }),
    ]);
    await settle();

    expect(calls).toEqual([]);
  });

  it('wakes up when a retry is due', async () => {
    const { show, calls } = setup();

    show([job('a', 1, { state: 'failed', attempts: 1, retryAt: later(30_000) })]);
    await vi.advanceTimersByTimeAsync(29_999);
    expect(calls).toEqual([]);

    await vi.advanceTimersByTimeAsync(1);
    expect(calls).toEqual(['claim a']);
  });

  it('takes over a draft when the other device lets its lease run out', async () => {
    const { show, calls } = setup();

    show([job('a', 1, { state: 'generating', attempts: 1, leaseUntil: later(LEASE_MS) })]);
    await vi.advanceTimersByTimeAsync(LEASE_MS);

    expect(calls).toEqual(['claim a']);
  });

  it('never sets a timer longer than an hour, so a far-off retry cannot overflow it', async () => {
    const { show, timers } = setup();

    show([job('a', 1, { state: 'failed', attempts: 1, retryAt: later(40 * 24 * 3_600_000) })]);
    await vi.advanceTimersByTimeAsync(10);

    expect(timers).toEqual([3_600_000]);
  });

  it('starts nothing while offline', async () => {
    let online = false;
    const { show, calls } = setup({ online: () => online });

    show([job('a', 1)]);
    await settle();
    expect(calls).toEqual([]);

    online = true;
    show([job('a', 1)]);
    await settle();
    expect(calls).toEqual(['claim a']);
  });

  it('cancels the draft of an item that left the Inbox, and stores nothing', async () => {
    const { show, calls, signals } = setup();

    show([job('a', 1)]);
    await settle();
    show([]);
    await settle();

    expect(signals[0]?.aborted).toBe(true);
    expect(calls).toEqual(['claim a']);
  });

  it('cancels a draft the learner restarted with an edit, then drafts the new text', async () => {
    const { show, calls, signals, requests } = setup();

    show([job('a', 1)]);
    await settle();
    show([{ ...job('a', 1, { revision: 1 }), text: 'text a2' }]);
    await settle();

    expect(signals[0]?.aborted).toBe(true);
    expect(calls).toEqual(['claim a', 'claim a']);
    expect(requests.map((request) => request.text)).toEqual(['text a', 'text a2']);
  });

  it('cancels a draft another device took over', async () => {
    const { show, signals } = setup();

    show([job('a', 1)]);
    await settle();
    show([
      job('a', 1, {
        state: 'generating',
        attempts: 2,
        claimId: 'other',
        leaseUntil: later(LEASE_MS),
      }),
    ]);
    await settle();

    expect(signals[0]?.aborted).toBe(true);
  });

  it('keeps drafting while snapshots still show states from before its claim', async () => {
    const { show, calls, signals } = setup();
    const expired: Partial<Draft> = {
      state: 'generating',
      attempts: 1,
      claimId: 'other-device',
      leaseUntil: START,
    };

    show([job('a', 1, expired)]);
    await settle();
    show([job('a', 1, { state: 'failed', attempts: 1, retryAt: START })]);
    await settle();

    expect(signals[0]?.aborted).toBe(false);
    expect(calls).toEqual(['claim a']);
  });

  it('stores nothing when it is stopped while the reply is already in flight', async () => {
    const { worker, show, calls, pending } = setup({ ignoreAbort: true });

    show([job('a', 1)]);
    await settle();
    worker.stop();
    pending.get('text a')?.resolve();
    await settle();

    expect(calls).toEqual(['claim a']);
  });

  it('does not ask the AI when it is stopped while the claim is in flight', async () => {
    let grant: (value: DraftJob) => void = () => {};
    const { worker, show, requests } = setup({
      claim: () =>
        new Promise((resolve) => {
          grant = resolve;
        }),
    });

    show([job('a', 1)]);
    await settle();
    worker.stop();
    grant(job('a', 1));
    await settle();

    expect(requests).toEqual([]);
  });

  it('does not claim while the learner context cannot be read', async () => {
    let ready = false;
    const { show, calls, errors } = setup({
      context: () => {
        if (!ready) throw new Error('Settings are loading.');
        return { languages: [], aboutMe: '', topics: [] };
      },
    });

    show([job('a', 1)]);
    await settle();
    expect(calls).toEqual([]);
    expect(errors).toHaveLength(1);

    ready = true;
    await vi.advanceTimersByTimeAsync(FIRST_PAUSE);
    expect(calls).toEqual(['claim a']);
  });

  it('reports a storage error and tries the item again later', async () => {
    let attempt = 0;
    const { show, calls, errors } = setup({
      claim: async (_, stored) => {
        attempt += 1;
        if (attempt === 1) throw new Error('unavailable');
        return stored ? { ...stored, draft: claim(stored.draft, 'x', START) } : null;
      },
    });

    show([job('a', 1)]);
    await settle();
    expect(errors).toHaveLength(1);

    await vi.advanceTimersByTimeAsync(FIRST_PAUSE);
    expect(calls).toEqual(['claim a', 'claim a']);
  });

  it('stops: cancels running drafts and timers, and writes nothing more', async () => {
    const { worker, show, calls, signals } = setup();

    show([job('a', 1), job('b', 2, { state: 'failed', attempts: 1, retryAt: later(30_000) })]);
    await settle();
    worker.stop();
    await vi.advanceTimersByTimeAsync(60_000);
    show([job('c', 3)]);
    await settle();

    expect(signals[0]?.aborted).toBe(true);
    expect(calls).toEqual(['claim a']);
  });
});
