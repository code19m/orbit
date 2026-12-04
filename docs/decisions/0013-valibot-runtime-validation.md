# 0013. Validate untrusted data with Valibot

- Status: Accepted
- Date: 2026-12-05

## Context

Orbit reads data it cannot trust at compile time:

- AI output. Gemini follows a response schema, but it can still return a field out of range, a wrong enum or a truncated object.
- Firestore documents. Old documents may predate a schema change, and the console can edit anything.
- URL search parameters, such as `?topic=` and the share target's `?title&text&url`.

TypeScript types disappear at runtime, so each of these needs a runtime check that produces typed values. The check runs on every AI answer and every snapshot, so it must be small and fast. `@solidjs/router` 2 already accepts Valibot schemas for typed search parameters.

## Decision

- Use **Valibot** (v1) for every runtime check of untrusted data.
- Schemas live in `domain/` next to the types they describe. Types are inferred from schemas (`v.InferOutput`), so a type and its check cannot drift apart.
- Invalid AI output counts as a failed attempt ([architecture.md §5](../architecture.md#5-ai)). An invalid Firestore document is skipped and reported to the console, never shown half-parsed.

## Alternatives considered

- **Zod:** the best known option, but its bundle is several times larger, because it is not split into tree-shakable functions.
- **Hand-written guards:** no dependency, but verbose and easy to get subtly wrong for nested objects. They also do not produce types.
- **Trust the response schema:** Gemini's structured output is not a guarantee, and Firestore data has no schema at all.

## Consequences

- Each schema adds only the validators it uses to the bundle.
- Every boundary has one obvious place to look for its shape.
- Contributors learn Valibot's functional API (`v.object`, `v.pipe`, `v.parse`), which differs from Zod's method chains.
