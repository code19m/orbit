import type { Card } from '~/data/schemas';
import type { Schedule } from '~/domain/scheduler';

/** The time "now" in tests that use these cards. */
export const NOW = new Date('2026-12-05T10:00:00Z');
/** `m` minutes after {@link NOW} (before it when negative). */
export const minutes = (m: number) => new Date(NOW.getTime() + m * 60_000);

/**
 * A card for component and feature tests. A review card was last practised three days ago
 * and is due an hour before {@link NOW}; a `fresh` card was never practised.
 */
export function card(
  id: string,
  change: { due?: Date; fresh?: boolean; topicIds?: string[]; siblingKey?: string } = {},
) {
  const fresh = change.fresh ?? false;
  const fsrs: Schedule = {
    dueAt: change.due ?? minutes(-60),
    lastReviewAt: fresh ? null : minutes(-60 * 24 * 3),
    stability: fresh ? 0 : 3,
    stabilityFast: fresh ? 0 : 3,
    difficulty: fresh ? 0 : 5,
    state: fresh ? 0 : 2,
    scheduleStatus: fresh ? 'new' : 'review',
    scheduledDays: fresh ? 0 : 3,
    learningStep: 0,
    reps: fresh ? 0 : 2,
    lapses: 0,
  };
  return {
    id,
    itemId: id,
    template: 'recognize',
    kind: 'vocab',
    siblingKey: change.siblingKey ?? id,
    topicIds: change.topicIds ?? [],
    suspended: false,
    retention: 0.85,
    rotation: 0,
    fsrs,
    createdAt: minutes(-60 * 24 * 7),
  } as Card;
}
