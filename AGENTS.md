# Agent guide

Instructions for AI coding agents working in this repository. Humans: see [CONTRIBUTING.md](CONTRIBUTING.md).

## Read first

The documents below are the source of truth. Read the ones relevant to your task before editing code, and update them in the same change when behaviour changes.

- [PRODUCT.md](PRODUCT.md): scope, principles, terminology
- [docs/learning-model.md](docs/learning-model.md): every scheduling, session, exercise and grading rule
- [docs/architecture.md](docs/architecture.md): layers, data model, security, connectivity
- `DESIGN.md`: tokens, components, motion (once written)
- [docs/decisions/](docs/decisions/): accepted ADRs. Do not contradict one; propose a superseding ADR instead

## Hard rules

- **Layers:**
  - `domain/` is pure TypeScript, with no DOM, Firebase or `Date.now()`; time and randomness are injected.
  - Only `data/` imports `firebase/*` (except `firebase/ai`).
  - Only `ai/` imports `firebase/ai`.
  - `ui/` knows nothing about the product.
- **Firestore:** a write that changes several documents is atomic: one batched write, or a transaction when it must read first.
- **Styling:** no browser-default or unstyled elements. Use tokens from `src/styles/tokens.css`, never literal colours, sizes or durations. Every animation has a `prefers-reduced-motion` path.
- **Copy:** plain English that a non-native speaker reads on the first try. No exclamation marks, no emoji, no guilt.
- **Dependencies:** a new runtime dependency needs an ADR and must support Solid 2.
- **Git:** Conventional Commits; one concern per PR. Do not add AI co-author trailers or "generated with" footers to commits or PRs.

## Skills

Design and motion skills are pinned in `skills-lock.json` and restored with `npx skills install` ([ADR 0011](docs/decisions/0011-pin-agent-skills.md)):

- `impeccable`: design craft rules. Use its written references only. **Do not run its `scripts/impeccable` binary.**
- `transitions-dev`, `transitions-polish`: motion recipes and the motion-token scale.

## Commands

Added with the app scaffold.
