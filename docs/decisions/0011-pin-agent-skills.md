# 0011. Pin third-party agent skills instead of vendoring them

- Status: Accepted
- Date: 2026-12-04

## Context

Design and motion work uses three third-party agent skills:

- `impeccable` (Apache-2.0)
- `transitions-dev` and `transitions-polish` (transitions.dev licence: free to use; redistributing the library as a competing kit is not allowed)

Orbit is MIT-licensed and public. Committing these files would redistribute other people's work under mixed terms.

Separately, the skills.sh security audit rated `impeccable` critical, because its launcher downloads and runs a binary engine. That engine is optional.

## Decision

- **Do not commit the skill files.** `.claude/skills/` and `.agents/` are git-ignored.
- **Commit `skills-lock.json`.** It pins each skill to a source commit and content hash. Contributors restore the skills with `npx skills install`.
- **Use impeccable's written guidance only.** Its binary engine is not run in this project.

## Alternatives considered

- **Vendor the files:** licence conflicts and silent drift from upstream.
- **Install globally per machine:** versions are not reproducible between contributors.

## Consequences

- A fresh clone has no skills until `npx skills install` runs. This is documented in CONTRIBUTING.md and AGENTS.md.
- Updating a skill is an explicit change to the lockfile, and it shows up in review.
