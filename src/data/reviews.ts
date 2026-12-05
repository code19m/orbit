import { doc, getDocs, increment, limit, orderBy, query, runTransaction } from 'firebase/firestore';
import { HISTORY_SIZE } from '~/domain/estimate';
import type { Exercise, Rating } from '~/domain/model';
import type { Schedule, Scheduler } from '~/domain/scheduler';
import { readDoc } from './convert';
import { type Card, type Device, parseCard, parseReview, type Review } from './schemas';
import { cardRef, reviewsRef, type UserStore } from './store';

export interface ReviewInput {
  /**
   * The id of the review log entry, made once per showing of the card ({@link newReviewId}).
   * Saving the same grade again, after an answer that was lost, then stores it only once.
   */
  reviewId: string;
  /** The card as the session read it. */
  card: Card;
  rating: Rating;
  exercise: Exercise;
  /** Time from showing the card to grading it. */
  elapsedMs: number;
  sessionId: string;
  device: Device;
}

/**
 * The card was graded somewhere else, usually on another device, after the session read it.
 * Its stored schedule stays as it is: a schedule from the older copy would undo that review.
 */
export class ReviewedElsewhereError extends Error {
  constructor() {
    super('This card was practised on another device.');
    this.name = 'ReviewedElsewhereError';
  }
}

/** An id for a review log entry, made on the device. */
export function newReviewId(store: UserStore): string {
  return doc(reviewsRef(store)).id;
}

const sameTime = (a: Date | null, b: Date | null) => a?.getTime() === b?.getTime();

/**
 * Grades a card: its new schedule and the review log entry are written together, in a
 * transaction that reads the card first. The card's rotation moves on, so the next review
 * shows a different example. `scheduler` must be the one for the card's memory target.
 * Returns the new schedule, for relearning within the session.
 *
 * Throws {@link ReviewedElsewhereError}, and writes nothing, when the stored card was reviewed
 * since the session read it. When the entry `reviewId` is already stored, this grade was saved
 * before: it returns the stored schedule and writes nothing.
 */
export async function recordReview(
  store: UserStore,
  input: ReviewInput,
  scheduler: Scheduler,
  now: Date,
): Promise<Schedule> {
  const { card } = input;
  const { schedule, before } = scheduler.review(card.fsrs, card.id, input.rating, now);
  const cardDoc = cardRef(store, card.itemId, card.template);
  const reviewDoc = doc(reviewsRef(store), input.reviewId);
  return runTransaction(store.db, async (tx) => {
    const [storedCard, storedReview] = await Promise.all([tx.get(cardDoc), tx.get(reviewDoc)]);
    const current = readDoc(storedCard, parseCard);
    if (current === null) throw new Error('The card is missing or damaged and cannot be graded.');
    if (storedReview.exists()) return current.fsrs;
    // Each review sets lastReviewAt, so a different one means a review this copy has not seen.
    if (!sameTime(current.fsrs.lastReviewAt, card.fsrs.lastReviewAt)) {
      throw new ReviewedElsewhereError();
    }
    tx.update(cardDoc, { fsrs: schedule, rotation: increment(1) });
    tx.set(reviewDoc, {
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
    return schedule;
  });
}

/** The latest reviews, newest first, for duration estimates (learning-model.md §7.4). */
export async function recentReviews(store: UserStore): Promise<Review[]> {
  const snapshot = await getDocs(
    query(reviewsRef(store), orderBy('reviewedAt', 'desc'), limit(HISTORY_SIZE)),
  );
  return snapshot.docs.flatMap((review) => readDoc(review, parseReview) ?? []);
}
