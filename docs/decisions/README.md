# Architecture decision records

An ADR records one decision that is expensive to reverse: the context, the choice, the alternatives and the consequences.

## Rules

- **One decision per file:** `NNNN-short-title.md`, numbered in order and never renumbered.
- **Statuses:** `Proposed` → `Accepted` → (`Superseded by NNNN` | `Deprecated`).
- **Accepted ADRs are not rewritten.** To change a decision, write a new ADR and mark the old one `Superseded by NNNN`; when the new one changes only part of it, mark the old one `Amended by NNNN`. Typos and broken links may be fixed in place.
- **Write an ADR when a change:**
  - adds or replaces a runtime dependency or service,
  - changes the data model or security rules,
  - changes a learning rule in [learning-model.md](../learning-model.md), or
  - cannot be reversed in one small pull request.
- **Ship an ADR in the same pull request** as the change it describes.

## Index

| # | Decision | Status |
|---|---|---|
| [0001](0001-record-decisions.md) | Record architecture decisions | Accepted |
| [0002](0002-installable-pwa.md) | Ship as an installable PWA | Accepted |
| [0003](0003-solidjs-typescript-vite.md) | SolidJS 2, TypeScript and Vite | Accepted |
| [0004](0004-firebase-only-backend.md) | Firebase as the only backend | Accepted |
| [0005](0005-gemini-via-firebase-ai-logic.md) | Gemini through Firebase AI Logic on the Spark plan | Accepted |
| [0006](0006-fsrs-two-button-grading.md) | FSRS scheduling with two-button grading | Accepted |
| [0007](0007-items-cards-levels.md) | Items, cards and two learning levels | Accepted, amended by 0017 |
| [0008](0008-online-only.md) | Assume a connection, and draft in the open app | Accepted, amended by 0015, 0016 and 0020 |
| [0009](0009-allowlist-access.md) | Access through an allowlist | Accepted |
| [0010](0010-css-tokens-kobalte.md) | CSS design tokens and unstyled Kobalte primitives | Accepted |
| [0011](0011-pin-agent-skills.md) | Pin third-party agent skills instead of vendoring them | Accepted |
| [0012](0012-voice-input-and-pronunciation.md) | Voice input through Gemini, pronunciation through device voices | Accepted, amended by 0021 |
| [0013](0013-valibot-runtime-validation.md) | Validate untrusted data with Valibot | Accepted |
| [0014](0014-native-select.md) | Use the browser's own select for long lists (amends 0010) | Accepted |
| [0015](0015-library-search-follows-every-item.md) | Library search follows every item of a state while it needs it (amends 0008) | Accepted |
| [0016](0016-first-grade-wins.md) | Keep the first grade when two devices grade the same card (amends 0008) | Accepted, amended by 0020 |
| [0017](0017-memory-target-applies-from-next-review.md) | Apply a changed memory target from each card's next review (amends 0007) | Accepted, amended by 0018 |
| [0018](0018-practice-without-a-length.md) | Practise without a session length, and pace new cards instead (amends 0017) | Accepted |
| [0019](0019-topics-from-one-list.md) | Take topics from the learner's list only, and keep every word in English | Accepted |
| [0020](0020-keep-what-the-learner-waits-for.md) | Keep on the device what the learner waits for (amends 0008 and 0016) | Accepted |
| [0021](0021-voice-input-on-the-device.md) | Write down speech on the device, with TinyASR (amends 0012) | Accepted |

## Template

```markdown
# NNNN. Title in the imperative

- Status: Proposed
- Date: YYYY-MM-DD

## Context
The forces at play: requirements, constraints, facts.

## Decision
What we will do, stated plainly.

## Alternatives considered
- **Option:** why it lost.

## Consequences
What becomes easier, what becomes harder, what we must watch.
```
