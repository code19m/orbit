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
  /**
   * Claims the item. Returns it as the claim transaction read it, so the draft uses the stored
   * text even when the local copy is behind; null when it cannot be claimed now. The claim may
   * first wait for this device's writes, so it reads the time from `now` when it starts.
   */
  claim(itemId: string, claimId: string, now: () => Date): Promise<DraftJob | null>;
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
 * A claim waits for this device's own writes (data/drafts.ts), so a refused claim usually
 * means another device changed the item and the listener has not shown it yet: the first
 * pause is short.
 */
export const RETRY_AFTER_MS = [2_000, 10_000, 60_000, 300_000] as const;
const LONGEST_PAUSE_MS = RETRY_AFTER_MS[RETRY_AFTER_MS.length - 1] ?? 300_000;

/** The longest single timer. Longer waits are checked again; timers overflow after 24.8 days. */
const MAX_TIMER_MS = 3_600_000;

const oldestFirst = (a: DraftJob, b: DraftJob) =>
  a.createdAt.getTime() - b.createdAt.getTime() || Number(a.id > b.id) - Number(a.id < b.id);

/** The stored draft state, as one comparable value. It changes whenever the server's does. */
const signature = (draft: Draft) =>
  [
    draft.revision,
    draft.state,
    draft.attempts,
    draft.claimId,
    draft.retryAt?.getTime(),
    draft.leaseUntil?.getTime(),
  ].join('|');

/**
 * True when `draft` comes after `claimed`: the draft was restarted since, or claimed again. A
 * snapshot from before the claim is never newer, so a late snapshot cannot cancel a good run.
 */
const newer = (draft: Draft, claimed: Draft) =>
  draft.revision > claimed.revision ||
  (draft.revision === claimed.revision && draft.attempts > claimed.attempts);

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
  /** The draft as this run's claim stored it; null until the claim returns. */
  claimed: Draft | null;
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

  const latest = (id: string) => jobs.find((job) => job.id === id);

  function hold(job: DraftJob): void {
    const from = signature(job.draft);
    const previous = holds.get(job.id);
    const repeats = previous?.from === from ? previous.repeats + 1 : 0;
    const pause = RETRY_AFTER_MS[repeats] ?? LONGEST_PAUSE_MS;
    holds.set(job.id, { from, repeats, until: now().getTime() + pause });
  }

  function isHeld(job: DraftJob, ms: number): boolean {
    const current = holds.get(job.id);
    return current !== undefined && current.from === signature(job.draft) && ms < current.until;
  }

  /** Cancels a run whose result would be thrown away: its item left, restarted or moved on. */
  function cancelIfLost(id: string, current: Run): void {
    const job = latest(id);
    const lost =
      job === undefined ||
      (current.claimed !== null &&
        job.draft.claimId !== current.claimId &&
        newer(job.draft, current.claimed));
    if (lost) current.controller.abort();
  }

  async function run(id: string, current: Run): Promise<void> {
    const { controller, claimId } = current;
    // Read first: a context that is not ready must not cost an attempt.
    const { topics, ...learner } = options.context();
    const claimed = await store.claim(id, claimId, now);
    if (claimed === null || controller.signal.aborted) return;
    current.claimed = claimed.draft;
    // A snapshot that arrived while the claim was in flight may already show it was lost.
    cancelIfLost(id, current);
    if (controller.signal.aborted) return;
    try {
      const { text, context, kind } = claimed;
      const proposal = await ai.draft(
        { ...learner, topics, text, context, kind },
        // Aborted without a reason, so the SDK reports a plain AbortError.
        { signal: controller.signal },
      );
      if (controller.signal.aborted) return;
      const provenance = { model: ai.model, promptVersion: ai.promptVersion };
      await store.complete(id, claimId, proposal, provenance, now());
    } catch (error) {
      // A cancelled draft writes nothing; its lease runs out and it counts as an attempt.
      if (controller.signal.aborted) return;
      const reason = error instanceof AiError ? error.reason : 'failed';
      await store.fail(id, claimId, reason, now());
    }
  }

  function start(job: DraftJob): void {
    const current: Run = {
      controller: new AbortController(),
      claimId: options.newId(),
      from: signature(job.draft),
      claimed: null,
    };
    running.set(job.id, current);
    run(job.id, current)
      .catch(report)
      .finally(() => {
        running.delete(job.id);
        // Wait for the item's new state only while the snapshot still shows the old one. A
        // cancelled run's item changed or left, so its new state may be tried at once.
        const shown = latest(job.id);
        if (
          !current.controller.signal.aborted &&
          shown &&
          signature(shown.draft) === current.from
        ) {
          hold(shown);
        }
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
      // A hold lasts only while the stored state it was set for is still the one shown.
      for (const [id, current] of holds) {
        const job = latest(id);
        if (!job || signature(job.draft) !== current.from) holds.delete(id);
      }
      for (const [id, current] of running) cancelIfLost(id, current);
      pump();
    },
    stop() {
      stopped = true;
      schedule(null);
      for (const current of running.values()) current.controller.abort();
    },
  };
}
