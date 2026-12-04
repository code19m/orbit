# 0003. SolidJS 2, TypeScript and Vite

- Status: Accepted
- Date: 2026-12-04

## Context

The owner chose SolidJS for this project. Solid 2.0 was released on 2026-11-17, and its official packages already support it:

- `@solidjs/web` 2
- `@solidjs/router` 2
- `@solidjs/vite-plugin` 3
- `@kobalte/core` 2

The app is small, runs on mid-range phones and has a tight JavaScript budget (first route ≤ 150 KB gzipped).

## Decision

- **SolidJS 2** with `@solidjs/router` 2.
- **TypeScript** in strict mode, with the flags listed in [architecture.md](../architecture.md#9-quality-bar).
- **Vite**, using `@solidjs/vite-plugin` and `vite-plugin-pwa`.
- **pnpm**, pinned through the `packageManager` field.
- **Biome** for linting and formatting.
- **Vitest** for unit and component tests, **Playwright** for end-to-end tests.

## Alternatives considered

- **Solid 1.9:** a more mature ecosystem, but a greenfield project would immediately start on the previous major version and face a migration soon. The libraries Orbit needs already support 2.0.
- **React:** the largest ecosystem, but a bigger runtime, and the owner wants to learn Solid.
- **ESLint with `eslint-plugin-solid`:** the plugin's reactivity rules target Solid 1. Biome is one fast tool for both lint and format. If a Solid 2-aware lint rule set ships, add it in a new ADR.

## Consequences

- Fine-grained reactivity and a small runtime help the performance budget.
- Early adopter risk: fewer Solid 2 examples, and libraries may lag. Mitigation: few runtime dependencies, and `domain/` stays framework-free.
- Every dependency choice must check Solid 2 compatibility, for example the peer range of `solid-js`.
