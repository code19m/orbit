# 0016. Keep the first grade when two devices grade the same card

- Status: Accepted. Amended by [0020](0020-keep-what-the-learner-waits-for.md)
- Date: 2026-12-05

## Context

[ADR 0008](0008-online-only.md) accepted a conflict between two devices: "Two devices grading the same card at the same moment would conflict. The later write wins the card state, and both reviews stay in the log."

The code does not do that. A grade is a transaction (`recordReview`, `data/reviews.ts`) that reads the stored card first. When the stored schedule is not the one the session read, another device reviewed the card since. The check compares `fsrs.reps` and `fsrs.lastReviewAt`: every review adds 1 to `reps`, so it also catches a review from a device whose clock is behind. The grade is then not stored, and `ReviewedElsewhereError` tells the session to skip the card (learning-model.md §6, architecture.md §7).

"The later write wins" would be wrong for spaced repetition. The later grade is computed from the schedule before the first review, so it would replace the first review's schedule with one that ignores it. The card's history would then hold two reviews for one step of the schedule.

## Decision

- **The first stored grade wins.** A grade is stored only while the card is as the session read it. Otherwise nothing is written, and the session skips the card with "This card was practised on another device, so it is skipped here." The summary does not count it.
- A grade saved again with the same review id (an earlier try landed, but its answer was lost) is not a conflict. The stored rating and schedule are returned, and nothing is written again, even when the card was deleted since.
- A card that is gone or cannot be read is a different case: `CardUnavailableError`, and the session skips the card too.
- This amends the last consequence of ADR 0008 only. Everything else in ADR 0008 stands.

## Alternatives considered

- **The later write wins** (ADR 0008's wording): the second grade replaces a schedule it never saw, and the log shows two reviews for one step.
- **Apply the second grade on top of the first:** it would be a second review of the same card seconds or minutes after the first. FSRS would count it as a separate review at a very short interval, so one recall would count as two.

## Consequences

- The card's schedule always follows the review log, one step per stored review.
- A learner who practises on two devices at once sometimes sees a card skipped with a notice. This is rare for one learner.
- `tests/emulator/data/practice.test.ts` guards the rule in the data layer (`ReviewedElsewhereError`), and `tests/e2e/practice.spec.ts` guards what the learner sees: a card graded on another device is skipped with the notice.
