# 0007. Items, cards and two learning levels

- Status: Accepted
- Date: 2026-12-04

## Context

The learner keeps three kinds of things: vocabulary, grammar rules and study questions. Some should become active knowledge; others only need to be recognised. Related forms (word families) help understanding, but a card that tests several facts cannot be graded honestly. The reasoning is in [learning-model.md](../learning-model.md) §3–4.

## Decision

- **Item** = what the learner captured and approved. **Card** = one reviewable direction of it, with its own FSRS state.
- **Three kinds:** `vocab`, `grammar`, `question`. Each kind has one content schema, one AI prompt and fixed card templates.
- **Two levels per item:**
  - *Recognize*: receptive cards only, retention 0.85.
  - *Master*: adds the productive `recall` card for vocabulary, retention 0.92.
- **"Learn this too"** creates new items linked by `parentId`. Linked items share a `siblingKey`, and practice never shows two siblings in one session.
- **Translation languages are a user setting** (ordered list, default `["uz","ru"]`). Content stores equivalents keyed by language code.
- **Every item stores `lang`** (`"en"` in v1), so another study language later needs no migration.

## Alternatives considered

- **One card per item, with a direction flag:** both directions would share one memory state, but recognising and producing a word are different memories.
- **Free-form priority (1–5):** no clear meaning for the scheduler or the learner.
- **A generic "note type" system (Anki-style templates):** powerful, but it bloats the product for one learner. Three fixed kinds cover the real use.
- **Decks:** split practice and fight interleaving. Topics filter sessions instead.

## Consequences

- The exercise logic is simple and fully testable: kind × level × stability → exercise.
- A new kind (for example a Quran passage) is a deliberate change: a new schema, prompt, templates and an ADR.
- Changing an item's level adds or suspends the `recall` card and updates retention. Existing review history is kept.

## Notes

- 2026-12-05: a level's memory target now applies from each card's next review. A grade uses the target the item's level has in Settings at that moment, and stores it as the card's `retention`. Changing the level, or the target in Settings, does not rewrite existing cards, but their next review uses the new target (learning-model.md §4). The consequence above still holds in effect: the new level's target applies from the next review.
