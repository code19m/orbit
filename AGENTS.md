# Agent guide

Instructions for AI coding agents working in this repository. Humans: see [CONTRIBUTING.md](CONTRIBUTING.md).

## Read first

The documents below are the source of truth. Read the ones relevant to your task before editing code, and update them in the same change when behaviour changes.

- [PRODUCT.md](PRODUCT.md): scope, principles, terminology
- [docs/learning-model.md](docs/learning-model.md): every scheduling, session, exercise and grading rule
- [docs/architecture.md](docs/architecture.md): layers, data model, security, connectivity
- [DESIGN.md](DESIGN.md): tokens, components, motion. Run `pnpm dev` and open `/?gallery` to see every component
- [docs/screens.md](docs/screens.md): what each screen shows, its states, shortcuts and messages
- [docs/decisions/](docs/decisions/): accepted ADRs. Do not contradict one; propose a superseding ADR instead

## Hard rules

- **Layers:**
  - `domain/` is pure TypeScript, with no DOM, Firebase or `Date.now()`; time and randomness are injected.
  - Only `data/` imports `firebase/*` (except `firebase/ai`).
  - Only `ai/` imports `firebase/ai`.
  - Only `platform/` imports from `engine/`, the built speech engine, which is under the GPL. Read [engine/README.md](engine/README.md) before changing anything there.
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

Use Node 24 (`.nvmrc`) and pnpm.

| Command | What it does |
|---|---|
| `pnpm dev` | Vite dev server |
| `pnpm emulators` | Firebase Auth and Firestore emulators (project `demo-orbit`) |
| `pnpm lint` / `pnpm format` | Biome check (fails on warnings) / Biome fix and format |
| `pnpm typecheck` | TypeScript, no emit |
| `pnpm check:layers` | Layer import rules ([architecture.md §4](docs/architecture.md)) |
| `pnpm test` / `pnpm test:coverage` | Unit and component tests; coverage enforces 100% in `src/domain/` |
| `pnpm test:emulator` | Firestore rules and data-layer tests against the emulator |
| `pnpm test:e2e` | Playwright on desktop and mobile Chromium, against emulators and the fake AI |
| `pnpm build` / `pnpm check:budget` | Production build / first-route JS budget (150 KB gzipped) |
| `pnpm check:deploy` | Refuses a build that must not go live (missing config, emulators, fake AI, debug token, another project). `firebase deploy` runs `pnpm build` and this first |
| `pnpm verify` | Everything CI's main job runs, in order |
| `pnpm icons` | Regenerate PNG icons from `public/favicon.svg` |

## Review process

Every pull request gets, before merge:

1. **CI green:** lint, types, layers, unit and coverage, rules, build and budget, end-to-end, CodeQL.
2. **Independent code review:** a reviewer that did not write the change reads the diff for bugs, rule breaks and missing tests.
3. **Third-party fact check:** every assumption about an external API (Solid 2, Router 2, Kobalte, Firebase, ts-fsrs, Valibot, Vite PWA, browser APIs) is checked against the installed package's types and docs or the vendor's documentation, not memory. Findings are fixed or recorded in the PR.
