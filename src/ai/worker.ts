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
  /** The current Inbox. Starts what can start and cancels drafts for items that left it. */
  update(jobs: readonly DraftJob[]): void;
  /** Cancels running drafts and timers. A cancelled draft stores no result. */
  stop(): void;
}

/** After a storage error (usually the connection), wait this long before trying the item again. */
export const STORE_RETRY_MS = 30_000;

const oldestFirst = (a: DraftJob, b: DraftJob) =>
  a.createdAt.getTime() - b.createdAt.getTime() || Number(a.id > b.id) - Number(a.id < b.id);

/** When a draft that cannot be claimed now becomes claimable, if ever. */
function claimableAt(draft: Draft): Date | null {
  if (draft.state === 'failed') return draft.retryAt;
  if (draft.state === 'generating' && draft.attempts < MAX_ATTEMPTS) return draft.leaseUntil;
  return null;
}

export function createDraftWorker(options: DraftWorkerOptions): DraftWorker {
  const { store, ai, now } = options;
  const online = options.online ?? (() => true);
  const report = options.onError ?? ((error: unknown) => console.error('Draft worker:', error));

  let jobs: readonly DraftJob[] = [];
  let stopped = false;
  let cancelTimer: (() => void) | null = null;
  const running = new Map<string, AbortController>();
  /**
   * Drafts this worker already acted on. A claim that the server refused, or a finished
   * attempt, changes the stored item, so the next snapshot brings a new draft object; until
   * then the old one is not tried again.
   */
  const handled = new WeakSet<Draft>();
  /** Items whose last storage call failed, with the time they may be tried again. */
  const pausedUntil = new Map<string, number>();

  async function run(job: DraftJob, controller: AbortController): Promise<void> {
    const claimId = options.newId();
    const claimed = await store.claim(job.id, claimId, now());
    if (claimed === null || controller.signal.aborted) return;
    try {
      const { topics, ...learner } = options.context();
      const proposal = await ai.draft(
        { ...learner, topics, text: job.text, context: job.context, kind: job.kind },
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
    const controller = new AbortController();
    running.set(job.id, controller);
    handled.add(job.draft);
    run(job, controller)
      .catch((error: unknown) => {
        // The store may not have changed, so no new snapshot will come: retry after a pause.
        handled.delete(job.draft);
        pausedUntil.set(job.id, now().getTime() + STORE_RETRY_MS);
        report(error);
      })
      .finally(() => {
        running.delete(job.id);
        pump();
      });
  }

  function schedule(at: number | null): void {
    cancelTimer?.();
    cancelTimer = null;
    if (at === null) return;
    cancelTimer = options.setTimer(pump, Math.max(0, at - now().getTime()));
  }

  function pump(): void {
    if (stopped) return;
    const time = now();
    const ms = time.getTime();
    for (const [id, until] of pausedUntil) if (until <= ms) pausedUntil.delete(id);

    const waiting = jobs.filter(
      (job) => !running.has(job.id) && !pausedUntil.has(job.id) && !handled.has(job.draft),
    );
    if (online()) {
      const ready = waiting.filter((job) => canClaim(job.draft, time)).sort(oldestFirst);
      for (const job of ready) {
        if (running.size >= MAX_CONCURRENT_DRAFTS) break;
        start(job);
      }
    }

    const due = [
      ...waiting.map((job) => claimableAt(job.draft)?.getTime() ?? Number.NaN),
      ...pausedUntil.values(),
    ].filter((at) => at > ms);
    schedule(due.length ? Math.min(...due) : null);
  }

  return {
    update(next) {
      if (stopped) return;
      jobs = next;
      const present = new Set(next.map((job) => job.id));
      for (const [id, controller] of running) if (!present.has(id)) controller.abort();
      pump();
    },
    stop() {
      stopped = true;
      schedule(null);
      for (const controller of running.values()) controller.abort();
    },
  };
}
