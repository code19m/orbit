# 0005. Gemini through Firebase AI Logic on the Spark plan

- Status: Accepted
- Date: 2026-12-04

## Context

Drafting cards, refining them, answering questions about them and checking sentences all need a language model. There is no server ([ADR 0004](0004-firebase-only-backend.md)), so the model must be called from the client without shipping an API key. Usage must not be able to create a bill.

Firebase AI Logic is Google's proxy for this. It supports the Gemini Developer API on the no-cost Spark plan, integrates App Check, and enforces a per-user rate limit (100 requests/min by default, adjustable as a project quota).

## Decision

- Call Gemini through `firebase/ai` with the Gemini Developer API backend.
- Keep the project on the **Spark plan with no billing account**, so the worst case is a used-up free tier, not a bill.
- Use one model constant (`AI_MODEL`), currently a Flash-Lite-class model for cost and latency.
- Use structured JSON output with a response schema, validated again in `domain/`.
- Enforce App Check with limited-use tokens, and lower the per-user rate limit to 20 requests/min.

## Alternatives considered

- **Gemini API key in the client:** anyone could copy it.
- **Cloud Functions proxy that checks the allowlist:** stronger, but it requires the Blaze plan and a billing account, plus server code.
- **Another provider (Anthropic, OpenAI) through a proxy:** requires our own server for the key.
- **Bring your own key** (each user's key stored on their device): the right model for many users, unnecessary for one. Kept as the path for a future multi-user version.

## Consequences

- Text the learner captures, and *About me*, are sent to Google. On the free tier, Google may use this data to improve its products. Documented in the README and in Settings.
- AI Logic does not check our allowlist. A signed-in, App-Check-passing visitor can spend the AI free tier up to the rate limit, but cannot touch any data. Accepted for v1.
- Free-tier limits cap throughput (requests per minute and per day). The draft worker queues and retries, so bursts (for example pasting 40 questions) finish gradually.
- Linking a billing account would move all Gemini usage to pay-as-you-go. Doing that requires a new ADR.
