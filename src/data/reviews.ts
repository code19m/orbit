import { doc, getDocs, increment, limit, orderBy, query, writeBatch } from 'firebase/firestore';
import { HISTORY_SIZE } from '~/domain/estimate';
import type { Exercise, Rating } from '~/domain/model';
import type { Schedule, Scheduler } from '~/domain/scheduler';
import { readDoc } from './convert';
import { type Card, type Device, parseReview, type Review } from './schemas';
import { cardRef, reviewsRef, type UserStore } from './store';

export interface ReviewInput {
  card: Card;
  rating: Rating;
  exercise: Exercise;
  /** Time from showing the card to grading it. */
  elapsedMs: number;
  sessionId: string;
  device: Device;
}

/**
 * Grades a card: its new schedule and the review log entry are written together. The card's
 * rotation moves on, so the next review shows a different example. `scheduler` must be the one
 * for the card's memory target. Returns the new schedule, for relearning within the session.
 */
export async function recordReview(
  store: UserStore,
  input: ReviewInput,
  scheduler: Scheduler,
  now: Date,
): Promise<Schedule> {
  const { card } = input;
  const { schedule, before } = scheduler.review(card.fsrs, card.id, input.rating, now);
  const batch = writeBatch(store.db);
  batch.update(cardRef(store, card.itemId, card.template), {
    fsrs: schedule,
    rotation: increment(1),
  });
  batch.set(doc(reviewsRef(store)), {
    cardId: card.id,
    itemId: card.itemId,
    rating: input.rating,
    exercise: input.exercise,
    reviewedAt: now,
    elapsedMs: Math.max(0, Math.round(input.elapsedMs)),
    before,
    sessionId: input.sessionId,
    device: input.device,
  });
  await batch.commit();
  return schedule;
}

/** The latest reviews, newest first, for duration estimates (learning-model.md §7.4). */
export async function recentReviews(store: UserStore): Promise<Review[]> {
  const snapshot = await getDocs(
    query(reviewsRef(store), orderBy('reviewedAt', 'desc'), limit(HISTORY_SIZE)),
  );
  return snapshot.docs.flatMap((review) => readDoc(review, parseReview) ?? []);
}
