# Contributing

Orbit is small on purpose. Before proposing a feature, read the product principles in [PRODUCT.md](PRODUCT.md). A change must help learners remember more per minute.

## Before you change anything

Read the document that owns the area you are touching:

| Area | Source of truth |
|---|---|
| Product scope and principles | [PRODUCT.md](PRODUCT.md) |
| Scheduling, exercises, grading, sessions | [docs/learning-model.md](docs/learning-model.md) |
| Layers, data model, security, connectivity | [docs/architecture.md](docs/architecture.md) |
| Visual system and motion | `DESIGN.md` |
| Past decisions | [docs/decisions/](docs/decisions/) |

## Workflow

- **Branches:** `type/short-name`, for example `feat/share-target`, `fix/session-budget`, `docs/learning-model`.
- **Commits:** [Conventional Commits](https://www.conventionalcommits.org/) (`feat:`, `fix:`, `docs:`, `refactor:`, `test:`, `chore:`, `ci:`). Write the subject in the imperative, at most 72 characters.
- **Pull requests:** one concern per PR. Fill in the template. `main` is protected, merges are squash-only, and CI must pass.
- **Docs as code:** if behaviour changes, the owning document changes in the same PR.
- **Decisions:** anything expensive to reverse gets an ADR ([rules](docs/decisions/README.md)).

## Development setup

Requirements: Node.js 24 (see `.nvmrc`), pnpm 10 through Corepack, and Java 21 or newer for the Firebase emulators.

```bash
corepack enable
pnpm install
pnpm exec playwright install chromium
cp .env.example .env.local   # fill in your Firebase web config, or set VITE_USE_EMULATORS=true
pnpm emulators               # in a second terminal, for local Auth and Firestore
pnpm dev
```

To run against a real Firebase project, or to deploy your own copy, follow [docs/deploy.md](docs/deploy.md).

Before you open a pull request, run `pnpm verify`. CI also runs `pnpm test:emulator` and `pnpm test:e2e`; see [AGENTS.md](AGENTS.md#commands) for every command.

### Agent skills

Design and motion work uses third-party agent skills. They are pinned in `skills-lock.json`, not committed ([ADR 0011](docs/decisions/0011-pin-agent-skills.md)). To restore them:

```bash
npx skills install
```

## Code standards

The full list is in [architecture.md §9](docs/architecture.md#9-quality-bar). In short:

- Strict TypeScript and Biome.
- Tests with every change. `domain/` keeps 100% branch coverage.
- Respect the layer rules: `domain/` has no I/O, and only `data/` and `ai/` import Firebase.
- UI follows `DESIGN.md` exactly. Check every screen at 375 px and 1280 px, in light and dark, by keyboard only, and with reduced motion.

## Reporting security issues

See [SECURITY.md](SECURITY.md). Never open a public issue for a vulnerability.
