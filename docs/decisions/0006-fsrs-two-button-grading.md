# 0006. FSRS scheduling with two-button grading

- Status: Accepted
- Date: 2026-12-04

## Context

Scheduling decides how much the learner remembers per minute spent. The algorithm must:

- be proven,
- handle irregular, late reviews without penalty (the learner keeps no streaks; see [PRODUCT.md](../../PRODUCT.md)), and
- accept a per-card memory target, which is how levels work ([ADR 0007](0007-items-cards-levels.md)).

## Decision

- Use **FSRS** through **`ts-fsrs`** (v6), with default parameters, fuzzing on and short-term learning steps on.
- Pass desired retention per card (Recognize 0.85, Master 0.92 by default). In practice this means one scheduler instance per retention value.
- **Grades: Again (1) = Forgot, Good (3) = Remembered.** No Hard or Easy in v1.
- Store every review in an append-only log with the state before the review, so personal parameter optimisation stays possible later.
- Wrap `ts-fsrs` in `domain/scheduler.ts`. No other module imports it.

## Alternatives considered

- **SM-2 (classic Anki):** fixed ease factors, worse fit to real forgetting, and it punishes late reviews.
- **Leitner boxes:** simple but coarse; no per-card retention target.
- **Four grades:** self-reported Hard and Easy are inconsistent and slow every review; FSRS works well with pass/fail.

## Consequences

- Late reviews are modelled correctly, which makes the no-pressure principle safe.
- Without Hard and Easy, a slightly hard success counts as plain success. FSRS absorbs this through difficulty.
- Changing grading later needs a migration only for new reviews; logs keep their original ratings.
