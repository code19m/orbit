# 0018. Practise without a session length, and pace new cards instead

- Status: Accepted
- Date: 2026-12-24

## Context

A session was a plan. Settings gave it a length (5, 10 or 20 minutes) and a number of new cards. Orbit estimated the time of each card, filled the length, and ended with a summary. **Practise more** then built the next plan from the cards that were left, and **Practise ahead** was a third way in, for when nothing was due.

So one deck had several buttons that all meant "give me cards", and the learner had to learn when each one shows. The owner asked why, and whether practice without a limit would harm the schedule.

It would not. FSRS-7 (`ts-fsrs` 6) counts the time that really passed since a card's last review, not the time it had planned:

- A card remembered again at once keeps its interval. The longer the learner waited, the more the review is worth, up to its full worth on time (figures in [learning-model.md §5](../learning-model.md)).
- *Forgot* brings the card back in minutes, whenever it happens.

The plan did protect two things that matter: new cards did not all come at once, and a card came only once.

## Decision

- **There is one way to practise.** *Start practice* on Today starts, and practice goes on until the learner stops or every card was shown. The session length, *Practise more* and *Practise ahead* are gone, with the time estimates behind them.
- **Order takes the place of the length:** due cards, then new ones, then cards that are not due yet, then the new cards over the limit, then learning steps taken early ([learning-model.md §7](../learning-model.md)). Within each group of reviews, the cards closest to being forgotten come first.
- **New cards are paced, not limited.** *New cards at once* (0, 5, 10 or 20) says how many may be in their first learning steps at a time. It uses the stored field of the old per-session limit, `session.newCards`, so nobody has to choose again.
- **A card comes once in a session**, and so does its sibling group. It comes back only for its learning steps.
- **Cards are read as the session goes:** their items ten at a time, and cards that are not due yet a hundred at a time, soonest due first. So among those, the ones closest to being forgotten come first within each hundred, not across the whole library.

## Alternatives considered

- **Keep the length and start the next session by itself:** it feels the same to the learner, but the length and the estimates would then decide nothing.
- **Stop when nothing is due, and ask to go on:** this is the split that this decision removes.
- **No limit on new cards at all:** an hour on a new list would put every word into its first steps at once, where they push each other out, and bring them all back on the same days.
- **A daily limit for new cards:** a quota. It tells a learner who has time and attention to stop ([PRODUCT.md](../../PRODUCT.md), principle 4).
- **Extra practice that does not count,** as a cram mode: a second kind of practice to explain, and it would hide real reviews from the schedule. FSRS already gives an early review the little credit it earns.

## Consequences

- A learner can always practise, and only has to know one button.
- Practice before the due date takes time that would earn more later. The order makes sure it is only spent when nothing better is left.
- A long session can start many new cards, and each comes back several times in its first days. The learner sets the pace, and *New cards at once* slows it down or stops it.
- A session reads less when it starts: the 200 recent reviews behind the time estimates are not read any more. A long one reads as it goes: per card, its item and the two documents of its grade (architecture.md §3, read budget).
- A card's item is read shortly before the card shows, not when the session starts. So a new level, set on another device, applies already to the cards that a running session has not read yet. This amends a consequence of [ADR 0017](0017-memory-target-applies-from-next-review.md), which said from the next session.
- The stored `session.minutes` of earlier versions is ignored. An earlier version that is still open reads its own default.
- `src/domain/scheduler.test.ts` guards that an early review never lowers a card's strength, and `src/domain/session.test.ts` guards the order.
