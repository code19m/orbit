# 0016. Keep the first grade when two devices grade the same card

- Status: Accepted
- Date: 2026-12-05

## Context

[ADR 0008](0008-online-only.md) accepted a conflict between two devices: "Two devices grading the same card at the same moment would conflict. The later write wins the card state, and both reviews stay in the log."

The code does not do that. A grade is a transaction (`recordReview`, `data/reviews.ts`) that reads the stored card first. When the stored schedule (`fsrs.reps` and `fsrs.lastReviewAt`) is not the one the session read, another device reviewed the card since. The grade is then not stored, and `ReviewedElsewhereError` tells the session to skip the card (learning-model.md §6, architecture.md §7).

"The later write wins" would be wrong for spaced repetition. The later grade is computed from the schedule before the first review, so it would replace the first review's schedule with one that ignores it. The card's history would then hold two reviews for one step of the schedule.

## Decision

- **The first stored grade wins.** A grade is stored only while the card is as the session read it. Otherwise nothing is written, and the session skips the card with "This card was practised on another device, so it is skipped here." The summary does not count it.
- A grade saved again with the same review id (an earlier try landed, but its answer was lost) is not a conflict. The stored rating and schedule are returned, and nothing is written again.
- This amends the last consequence of ADR 0008 only. Everything else in ADR 0008 stands.

## Alternatives considered

- **The later write wins** (ADR 0008's wording): the second grade replaces a schedule it never saw, and the log shows two reviews for one step.
- **Apply the second grade on top of the first:** the learner answered the same card twice within minutes. The second answer says little about memory, and FSRS would read it as a very short interval.

## Consequences

- The card's schedule always follows the review log, one step per stored review.
- A learner who practises on two devices at once sometimes sees a card skipped with a notice. This is rare for one learner.
- An end-to-end test in tests/e2e/practice.spec.ts guards this: a card graded on another device is skipped here.
