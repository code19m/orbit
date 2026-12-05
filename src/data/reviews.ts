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

/** The stored card is gone (deleted on another device) or damaged, so it cannot be graded. */
export class CardUnavailableError extends Error {
  constructor(path: string) {
    super(`The card is missing or damaged and cannot be graded: ${path}`);
    this.name = 'CardUnavailableError';
  }
}

/** An id for a review log entry, made on the device. */
export function newReviewId(store: UserStore): string {
  return doc(reviewsRef(store)).id;
}

/** A grade as it is stored. */
export interface StoredReview {
  rating: Rating;
  /**
   * The card's schedule after the review, for relearning within the session. For a card that
   * was deleted after its grade was stored, the schedule this grade gives it.
   */
  schedule: Schedule;
}

/**
 * Whether the stored schedule is still the one this copy was read with. Every review adds 1
 * to `reps`, also one a device with a clock behind makes at the time of the last review, which
 * keeps `lastReviewAt` as it was.
 */
const sameSchedule = (stored: Schedule, read: Schedule) =>
  stored.reps === read.reps && stored.lastReviewAt?.getTime() === read.lastReviewAt?.getTime();

/**
 * Grades a card: its new schedule and the review log entry are written together, in a
 * transaction that reads the card first. The card's rotation moves on, so the next review
 * shows a different example. `scheduler` is the one for the memory target of the card's level
 * now (learning-model.md §4); the card stores that target as its `retention`, the one its last
 * review used.
 *
 * Throws, and writes nothing, {@link ReviewedElsewhereError} when the stored card was reviewed
 * since the session read it, and {@link CardUnavailableError} when it is gone or damaged.
 * When the entry `reviewId` is already stored, this grade was saved before and only its answer
 * was lost: it writes nothing and returns what is stored, whichever button was pressed this
 * time, also when the card was deleted since.
 */
export async function recordReview(
  store: UserStore,
  input: ReviewInput,
  scheduler: Scheduler,
  now: Date,
): Promise<StoredReview> {
  const { card } = input;
  const { schedule, before } = scheduler.review(card.fsrs, card.id, input.rating, now);
  const cardDoc = cardRef(store, card.itemId, card.template);
  const reviewDoc = doc(reviewsRef(store), input.reviewId);
  return runTransaction(store.db, async (tx) => {
    const [storedCard, storedReview] = await Promise.all([tx.get(cardDoc), tx.get(reviewDoc)]);
    const current = readDoc(storedCard, parseCard);
    // First: a grade that is stored counts, even when its card is gone now.
    if (storedReview.exists()) {
      const stored = readDoc(storedReview, parseReview);
      return { rating: stored?.rating ?? input.rating, schedule: current?.fsrs ?? schedule };
    }
    if (current === null) throw new CardUnavailableError(cardDoc.path);
    if (!sameSchedule(current.fsrs, card.fsrs)) throw new ReviewedElsewhereError();
    tx.update(cardDoc, {
      fsrs: schedule,
      retention: scheduler.retention,
      rotation: increment(1),
    });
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
    return { rating: input.rating, schedule };
  });
}

/** The latest reviews, newest first, for duration estimates (learning-model.md §7.4). */
export async function recentReviews(store: UserStore): Promise<Review[]> {
  const snapshot = await getDocs(
    query(reviewsRef(store), orderBy('reviewedAt', 'desc'), limit(HISTORY_SIZE)),
  );
  return snapshot.docs.flatMap((review) => readDoc(review, parseReview) ?? []);
}
