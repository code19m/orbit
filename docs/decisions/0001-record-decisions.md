# 0001. Record architecture decisions

- Status: Accepted
- Date: 2026-12-04

## Context

Orbit is built by one owner with AI assistance and is published as open source. Decisions that only live in chat history get lost, and future contributors (human or agent) need to know why things are the way they are before changing them.

## Decision

Record decisions that are expensive to reverse as ADRs in `docs/decisions/`, using the rules and template in [README.md](README.md).

Each kind of documentation has one home:

- product truth in [PRODUCT.md](../../PRODUCT.md)
- teaching rules in [learning-model.md](../learning-model.md)
- structure in [architecture.md](../architecture.md)
- visual system in `DESIGN.md`

## Alternatives considered

- **Decisions only in `architecture.md`:** the "why" gets overwritten when the "how" changes.
- **GitHub issues or discussions:** they are not versioned with the code and are hard for agents to find.

## Consequences

- Each structural pull request carries a short extra document.
- Reviewers can check whether a change contradicts an accepted decision.
