import * as v from 'valibot';
import { describe, expect, it } from 'vitest';
import { DAY_MS, Rating } from './model';
import { createSchedulers, isNew, type Schedule, ScheduleSchema } from './scheduler';

const now = new Date('2026-12-05T10:00:00Z');
const at = (ms: number) => new Date(now.getTime() + ms);
const MINUTE = 60_000;

async function reviewed(retention: number, grades: Rating[], id = 'card-1') {
  const scheduler = await createSchedulers().get(retention);
  let schedule = scheduler.newSchedule(id, now);
  for (const grade of grades) {
    schedule = scheduler.review(schedule, id, grade, schedule.dueAt).schedule;
  }
  return schedule;
}

describe('scheduler', () => {
  it('makes a new card due at once', async () => {
    const scheduler = await createSchedulers().get(0.9);
    const schedule = scheduler.newSchedule('card-1', now);
    expect(isNew(schedule)).toBe(true);
    expect(schedule.dueAt).toEqual(now);
    expect(v.safeParse(ScheduleSchema, schedule).success).toBe(true);
  });

  it('keeps short learning steps: a new card graded Remembered returns in 10 minutes', async () => {
    const schedule = await reviewed(0.92, [Rating.Remembered]);
    expect(isNew(schedule)).toBe(false);
    expect(schedule.dueAt).toEqual(at(10 * MINUTE));
  });

  it('grows intervals with each success and moves to whole days', async () => {
    const intervals: number[] = [];
    let previous: Schedule | undefined;
    for (let reviews = 2; reviews <= 5; reviews++) {
      const schedule = await reviewed(0.9, Array(reviews).fill(Rating.Remembered));
      if (previous) intervals.push(schedule.dueAt.getTime() - previous.dueAt.getTime());
      previous = schedule;
    }
    expect(intervals[0]).toBeGreaterThanOrEqual(DAY_MS);
    expect(intervals[1]).toBeGreaterThan(intervals[0] as number);
    expect(intervals[2]).toBeGreaterThan(intervals[1] as number);
  });

  it('sends a forgotten review card to relearning in 10 minutes', async () => {
    const learned = await reviewed(0.9, [Rating.Remembered, Rating.Remembered]);
    const scheduler = await createSchedulers().get(0.9);
    const lapse = scheduler.review(learned, 'card-1', Rating.Forgot, learned.dueAt).schedule;
    expect(lapse.lapses).toBe(1);
    expect(lapse.state).toBe(3);
    expect(lapse.dueAt).toEqual(new Date(learned.dueAt.getTime() + 10 * MINUTE));
  });

  it('counts an early review for the time that passed, and never against the learner', async () => {
    // What practice without a limit rests on (learning-model.md §5, ADR 0018). Stability, as
    // the intervals are fuzzed.
    const scheduler = await createSchedulers().get(0.92);
    for (const reviews of [2, 3, 5]) {
      const learned = await reviewed(0.92, Array(reviews).fill(Rating.Remembered));
      const last = (learned.lastReviewAt as Date).getTime();
      const [atOnce, early, halfway, onTime] = [0, 0.1, 0.5, 1].map((part) => {
        const now = new Date(last + part * (learned.dueAt.getTime() - last));
        return scheduler.review(learned, 'card-1', Rating.Remembered, now).schedule.stability;
      }) as [number, number, number, number];

      expect(atOnce).toBeCloseTo(learned.stability, 0);
      expect(atOnce).toBeGreaterThanOrEqual(learned.stability);
      expect(early).toBeGreaterThan(atOnce);
      expect(halfway).toBeGreaterThan(early);
      expect(onTime).toBeGreaterThan(halfway);
    }
  });

  it('schedules a higher memory target sooner', async () => {
    const grades = [Rating.Remembered, Rating.Remembered, Rating.Remembered];
    const master = await reviewed(0.95, grades);
    const recognize = await reviewed(0.8, grades);
    expect(master.dueAt.getTime()).toBeLessThan(recognize.dueAt.getTime());
  });

  it('fuzzes intervals per card, and repeats them for the same card (seeded fuzz)', async () => {
    const grades = Array(4).fill(Rating.Remembered);
    expect(await reviewed(0.9, grades)).toEqual(await reviewed(0.9, grades));
    const ids = ['card-1', 'card-2', 'card-3', 'card-4', 'card-5'];
    const due = await Promise.all(ids.map((id) => reviewed(0.9, grades, id)));
    expect(new Set(due.map((schedule) => schedule.dueAt.getTime())).size).toBeGreaterThan(1);
  });

  it('accepts a review stamped before the last one, from a device whose clock is behind', async () => {
    const learned = await reviewed(0.9, [Rating.Remembered, Rating.Remembered]);
    const scheduler = await createSchedulers().get(0.9);
    const behind = new Date((learned.lastReviewAt as Date).getTime() - MINUTE);
    const { schedule } = scheduler.review(learned, 'card-1', Rating.Remembered, behind);
    expect(schedule.lastReviewAt).toEqual(learned.lastReviewAt);
    expect(schedule.reps).toBe(learned.reps + 1);
  });

  it('records the memory state before each review', async () => {
    const scheduler = await createSchedulers().get(0.9);
    const fresh = scheduler.newSchedule('card-1', now);
    expect(scheduler.review(fresh, 'card-1', Rating.Remembered, now).before).toEqual({
      s: 0,
      d: 0,
      r: 0,
    });
    const learned = await reviewed(0.9, [Rating.Remembered, Rating.Remembered]);
    const { before } = scheduler.review(learned, 'card-1', Rating.Remembered, learned.dueAt);
    expect(before.s).toBe(learned.stability);
    expect(before.r).toBeGreaterThan(0.85);
    expect(before.r).toBeLessThan(0.95);
  });
});

describe('createSchedulers', () => {
  it('reuses one scheduler per memory target', () => {
    const schedulers = createSchedulers();
    expect(schedulers.get(0.9)).toBe(schedulers.get(0.9));
    expect(schedulers.get(0.9)).not.toBe(schedulers.get(0.85));
  });

  it('gives the chance of recall, falling over time', async () => {
    const schedulers = createSchedulers();
    expect(() => schedulers.retrievability({} as Schedule, now)).toThrow('ready()');
    await schedulers.ready();
    await schedulers.ready();
    const learned = await reviewed(0.9, [Rating.Remembered, Rating.Remembered]);
    const reviewedAt = learned.lastReviewAt as Date;
    const soon = schedulers.retrievability(learned, reviewedAt);
    const late = schedulers.retrievability(learned, new Date(reviewedAt.getTime() + 30 * DAY_MS));
    expect(soon).toBeGreaterThan(late);
    expect(schedulers.retrievability(learned, new Date(0))).toBe(soon);
    const fresh = (await schedulers.get(0.9)).newSchedule('card-2', now);
    expect(schedulers.retrievability(fresh, now)).toBe(0);
  });
});
