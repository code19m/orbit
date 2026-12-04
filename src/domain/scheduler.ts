import { DefaultScheduler, Rating as FsrsRating } from 'ts-fsrs';
import * as v from 'valibot';
import { DAY_MS, type Rating } from './model';

/**
 * The only module that knows ts-fsrs (ADR 0006). FSRS-7 with default parameters, interval fuzz
 * and learning steps. ts-fsrs 6 lets FSRS-7 skip learning steps by default
 * (`allowModelOverride`), which would send a new card graded Remembered days away at once;
 * the learning model keeps short steps, so it is turned off.
 */

const SCHEDULE_STATUSES = ['new', 'learning', 'review'] as const;

/** A card's FSRS state as stored in Firestore (`card.fsrs`). */
const amount = v.pipe(v.number(), v.finite(), v.minValue(0));
const count = v.pipe(v.number(), v.integer(), v.minValue(0));

export const ScheduleSchema = v.object({
  dueAt: v.date(),
  lastReviewAt: v.nullable(v.date()),
  stability: amount,
  stabilityFast: amount,
  difficulty: amount,
  /** 0 new, 1 learning, 2 review, 3 relearning. */
  state: v.picklist([0, 1, 2, 3]),
  scheduleStatus: v.picklist(SCHEDULE_STATUSES),
  scheduledDays: amount,
  learningStep: count,
  reps: count,
  lapses: count,
});
export type Schedule = v.InferOutput<typeof ScheduleSchema>;

/** Memory state just before a review, kept in the review log (`before`). */
export interface MemorySnapshot {
  /** Stability in days. */
  s: number;
  /** Difficulty, 1 to 10 (0 for a new card). */
  d: number;
  /** Chance of recall at the moment of the review. */
  r: number;
}

export interface Scheduler {
  readonly retention: number;
  /** The schedule of a card that was never reviewed; due at once. */
  newSchedule(cardId: string, now: Date): Schedule;
  /** The schedule after a review, and the memory state just before it. */
  review(
    schedule: Schedule,
    cardId: string,
    rating: Rating,
    now: Date,
  ): { schedule: Schedule; before: MemorySnapshot };
}

/** True while a card has never been reviewed. */
export function isNew(schedule: Schedule): boolean {
  return schedule.state === 0;
}

async function createScheduler(retention: number): Promise<Scheduler> {
  const fsrs = await DefaultScheduler({
    desiredRetention: retention,
    enableFuzz: true,
    enableShortTerm: true,
    allowModelOverride: false,
  });

  const toSchedule = (card: Schedule & { cardId?: unknown }): Schedule => ({
    dueAt: card.dueAt,
    lastReviewAt: card.lastReviewAt,
    stability: card.stability,
    stabilityFast: card.stabilityFast,
    difficulty: card.difficulty,
    state: card.state,
    scheduleStatus: card.scheduleStatus,
    scheduledDays: card.scheduledDays,
    learningStep: card.learningStep,
    reps: card.reps,
    lapses: card.lapses,
  });

  return {
    retention,
    newSchedule: (cardId, now) => toSchedule(fsrs.newCard({ now, cardId })),
    review: (schedule, cardId, rating, now) => {
      // Another device's clock may be ahead. ts-fsrs rejects a review before the last one,
      // so such a review counts as made at the moment of the last one.
      const at = schedule.lastReviewAt && schedule.lastReviewAt > now ? schedule.lastReviewAt : now;
      const before = {
        s: schedule.stability,
        d: schedule.difficulty,
        r: retrievability(schedule, at, fsrs.model.forgettingCurve),
      };
      const grade = rating === 1 ? FsrsRating.Again : FsrsRating.Good;
      const { card } = fsrs.review({ card: { ...schedule, cardId }, grade, now: at });
      return { schedule: toSchedule(card), before };
    },
  };
}

type ForgettingCurve = (state: Schedule, elapsedDays: number) => number;

function retrievability(schedule: Schedule, now: Date, curve: ForgettingCurve): number {
  if (schedule.lastReviewAt === null) return 0;
  const elapsedDays = Math.max(0, (now.getTime() - schedule.lastReviewAt.getTime()) / DAY_MS);
  return curve(schedule, elapsedDays);
}

/**
 * Builds and keeps one scheduler per memory target (ts-fsrs takes retention per scheduler).
 * Also answers retrievability, which does not depend on the target.
 */
export function createSchedulers() {
  const byRetention = new Map<number, Promise<Scheduler>>();
  let curve: ForgettingCurve | undefined;

  const get = (retention: number): Promise<Scheduler> => {
    let scheduler = byRetention.get(retention);
    if (!scheduler) {
      scheduler = createScheduler(retention);
      byRetention.set(retention, scheduler);
    }
    return scheduler;
  };

  return {
    get,
    /**
     * Loads the forgetting curve once. Call before `retrievability`; the curve is the same
     * for every memory target.
     */
    async ready(): Promise<void> {
      if (curve) return;
      const fsrs = await DefaultScheduler();
      curve = fsrs.model.forgettingCurve;
    },
    /** Chance of recall now, from 0 to 1; 0 for a card that was never reviewed. */
    retrievability(schedule: Schedule, now: Date): number {
      if (!curve) throw new Error('Call ready() before retrievability().');
      return retrievability(schedule, now, curve);
    },
  };
}

export type Schedulers = ReturnType<typeof createSchedulers>;
