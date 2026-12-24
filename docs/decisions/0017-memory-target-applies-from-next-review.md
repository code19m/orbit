# 0017. Apply a changed memory target from each card's next review

- Status: Accepted. Amended by [0018](0018-practice-without-a-length.md)
- Date: 2026-12-05

## Context

[ADR 0007](0007-items-cards-levels.md) maps each level to a memory target (desired retention: the chance of recall at which FSRS schedules the next review). Its last consequence says that changing an item's level "updates retention".

The code did this unevenly. A new level rewrote the stored target of the item's cards, but a new target in Settings changed nothing until the card's level changed again. So two cards of the same level could follow different targets for months, and the Settings screen did not do what it says.

Rewriting every card when a target changes is also costly: one learner can have thousands of cards, and Firestore limits one batched write to 500 changes.

## Decision

- **A grade uses the target from Settings** for the item's level, as read when the session started. It stores that target as the card's `retention`, so each card records the target its last review used.
- **A change takes effect from each card's next review.** A new target in Settings, or a new level for an item, applies to the interval after that card's next review. Due dates do not move at once.
- **Level, topic and archive changes do not rewrite the target** of existing cards. A level change still adds or suspends the `recall` card (ADR 0007).
- This amends the last consequence of ADR 0007 only. Everything else in ADR 0007 stands.

## Alternatives considered

- **Rewrite every card of the level when a target changes:** many writes, split across batches that cannot be atomic together, and every due date would move on the same day, which can bring a pile of reviews at once.
- **Apply a new target to new cards only:** old cards would keep the old target forever, so the setting would mean different things for different cards.

## Consequences

- Settings and levels mean the same thing for every card, from its next review.
- A change shows slowly: a card due in two months keeps its current due date. learning-model.md §4 tells the learner this.
- A grade computed during a session uses the target read at the session start. A change made on another device during that session applies from the next session.
- `tests/emulator/data/practice.test.ts` guards that a grade stores the target it used, and `tests/emulator/data/items.test.ts` guards that a level change does not rewrite it.
