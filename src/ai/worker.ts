import type { Proposal } from '~/domain/content';
import { canClaim, type Draft, MAX_ATTEMPTS, MAX_CONCURRENT_DRAFTS } from '~/domain/draft';
import type { ItemKind } from '~/domain/model';
import { type AiClient, AiError, type Learner } from './client';

/**
 * The draft worker (architecture.md §5). It runs in the open app, drafts Inbox items in the
 * background, at most two at a time, oldest first, and wakes up when a retry or a lease is due.
 * The rules live in domain/draft.ts; the store applies them inside transactions.
 */

/** An Inbox item, as far as drafting needs it. A data `Item` fits this shape. */
export interface DraftJob {
  id: string;
  text: string;
  context: { sentence?: string | undefined; source?: string | undefined };
  kind: ItemKind | null;
  createdAt: Date;
  draft: Draft;
}

/** The storage steps, each one transaction in `data/drafts.ts`. */
export interface DraftStore {
  /** Claims the item; null when it cannot be claimed now. */
  claim(itemId: string, claimId: string, now: Date): Promise<unknown>;
  /** Stores the proposal; false when the claim was lost. */
  complete(
    itemId: string,
    claimId: string,
    proposal: Proposal,
    provenance: { model: string; promptVersion: number },
    now: Date,
  ): Promise<boolean>;
  /** Records a failed attempt; false when the claim was lost. */
  fail(itemId: string, claimId: string, error: string, now: Date): Promise<boolean>;
}

/** What every draft needs to know about the learner, read when the draft starts. */
export interface DraftContext extends Learner {
  topics: readonly string[];
}

export interface DraftWorkerOptions {
  store: DraftStore;
  ai: AiClient;
  context: () => DraftContext;
  now: () => Date;
  /** A new random id for each claim. */
  newId: () => string;
  /** Runs `run` after `ms`; returns a function that cancels it. */
  setTimer: (run: () => void, ms: number) => () => void;
  /** False while offline: nothing new starts. Call `update` again when it changes. */
  online?: () => boolean;
  /** Reports a storage error; the worker carries on. */
  onError?: (error: unknown) => void;
}

export interface DraftWorker {
  /**
   * The current Inbox. Starts what can start, and cancels drafts whose result would be thrown
   * away: the item left the Inbox, was restarted by an edit, or was taken over.
   */
  update(jobs: readonly DraftJob[]): void;
  /** Cancels running drafts and timers. A cancelled draft stores no result. */
  stop(): void;
}

/**
 * Pauses before an item whose stored state has not changed is tried again: after a refused
 * claim, a finished attempt or a storage error. Each repeat with the same state waits longer.
 * A refused claim usually means the local copy is behind (a local write the server has not
 * seen yet, or another device's claim on its way), and the next snapshot changes the state.
 */
export const RETRY_AFTER_MS = [10_000, 60_000, 300_000] as const;

/** The longest single timer. Longer waits are checked again; timers overflow after 24.8 days. */
const MAX_TIMER_MS = 3_600_000;

const oldestFirst = (a: DraftJob, b: DraftJob) =>
  a.createdAt.getTime() - b.createdAt.getTime() || Number(a.id > b.id) - Number(a.id < b.id);

/** The stored draft state, as one comparable value. It changes whenever the server's does. */
const signature = (draft: Draft) =>
  [
    draft.state,
    draft.attempts,
    draft.claimId,
    draft.retryAt?.getTime(),
    draft.leaseUntil?.getTime(),
  ].join('|');

/** When a draft that cannot be claimed now becomes claimable, if ever. */
function claimableAt(draft: Draft): Date | null {
  if (draft.state === 'failed') return draft.retryAt;
  if (draft.state === 'generating' && draft.attempts < MAX_ATTEMPTS) return draft.leaseUntil;
  return null;
}

interface Run {
  controller: AbortController;
  claimId: string;
  /** The draft state the run started from. */
  from: string;
  /** True once a snapshot showed this run's claim. */
  seen: boolean;
}

interface Hold {
  /** The draft state the worker last acted on. */
  from: string;
  until: number;
  repeats: number;
}

export function createDraftWorker(options: DraftWorkerOptions): DraftWorker {
  const { store, ai, now } = options;
  const online = options.online ?? (() => true);
  const report = options.onError ?? ((error: unknown) => console.error('Draft worker:', error));

  let jobs: readonly DraftJob[] = [];
  let stopped = false;
  let cancelTimer: (() => void) | null = null;
  const running = new Map<string, Run>();
  /** Items to leave alone until their stored state changes or the pause ends. */
  const holds = new Map<string, Hold>();

  function hold(job: DraftJob): void {
    const from = signature(job.draft);
    const previous = holds.get(job.id);
    const repeats = previous?.from === from ? previous.repeats + 1 : 0;
    const pause = RETRY_AFTER_MS[Math.min(repeats, RETRY_AFTER_MS.length - 1)] ?? 0;
    holds.set(job.id, { from, repeats, until: now().getTime() + pause });
  }

  function isHeld(job: DraftJob, ms: number): boolean {
    const current = holds.get(job.id);
    return current !== undefined && current.from === signature(job.draft) && ms < current.until;
  }

  async function run(job: DraftJob, { controller, claimId }: Run): Promise<void> {
    // Read first: a context that is not ready must not cost an attempt.
    const { topics, ...learner } = options.context();
    const claimed = await store.claim(job.id, claimId, now());
    if (claimed === null || controller.signal.aborted) return;
    try {
      const proposal = await ai.draft(
        { ...learner, topics, text: job.text, context: job.context, kind: job.kind },
        // Aborted without a reason, so the SDK reports a plain AbortError.
        { signal: controller.signal },
      );
      if (controller.signal.aborted) return;
      const provenance = { model: ai.model, promptVersion: ai.promptVersion };
      await store.complete(job.id, claimId, proposal, provenance, now());
    } catch (error) {
      // A cancelled draft writes nothing; its lease runs out and it counts as an attempt.
      if (controller.signal.aborted) return;
      const reason = error instanceof AiError ? error.reason : 'failed';
      await store.fail(job.id, claimId, reason, now());
    }
  }

  function start(job: DraftJob): void {
    const current: Run = {
      controller: new AbortController(),
      claimId: options.newId(),
      from: signature(job.draft),
      seen: false,
    };
    running.set(job.id, current);
    run(job, current)
      .catch(report)
      .finally(() => {
        running.delete(job.id);
        // A cancelled run's item changed or left, so its new state may be tried at once.
        if (!current.controller.signal.aborted) hold(job);
        pump();
      });
  }

  function schedule(at: number | null): void {
    cancelTimer?.();
    cancelTimer = null;
    if (at === null) return;
    const delay = Math.min(Math.max(0, at - now().getTime()), MAX_TIMER_MS);
    cancelTimer = options.setTimer(pump, delay);
  }

  function pump(): void {
    if (stopped) return;
    const time = now();
    const ms = time.getTime();
    const waiting = jobs.filter((job) => !running.has(job.id) && !isHeld(job, ms));
    if (online()) {
      const ready = waiting.filter((job) => canClaim(job.draft, time)).sort(oldestFirst);
      for (const job of ready) {
        if (running.size >= MAX_CONCURRENT_DRAFTS) break;
        start(job);
      }
    }
    const due = [
      ...waiting.map((job) => claimableAt(job.draft)?.getTime() ?? Number.NaN),
      ...[...holds.values()].map((current) => current.until),
    ].filter((at) => at > ms);
    schedule(due.length ? Math.min(...due) : null);
  }

  return {
    update(next) {
      if (stopped) return;
      jobs = next;
      const byId = new Map(next.map((job) => [job.id, job]));
      for (const id of holds.keys()) if (!byId.has(id)) holds.delete(id);
      for (const [id, current] of running) {
        const job = byId.get(id);
        if (job?.draft.claimId === current.claimId) {
          current.seen = true;
          continue;
        }
        // Gone from the Inbox, or no longer this run's claim (restarted by an edit, or taken
        // over by another device): the result would be thrown away. A snapshot still showing
        // the state from before the claim is only late.
        const lost = job === undefined || current.seen || signature(job.draft) !== current.from;
        if (lost) current.controller.abort();
      }
      pump();
    },
    stop() {
      stopped = true;
      schedule(null);
      for (const current of running.values()) current.controller.abort();
    },
  };
}
