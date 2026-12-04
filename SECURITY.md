# Security policy

## Reporting a vulnerability

Use GitHub's private reporting: **Security → Report a vulnerability** on this repository. Do not open a public issue. You will get a reply within 7 days.

## Scope

Orbit has no server code. Its security model is described in [docs/architecture.md §6](docs/architecture.md#6-security):

- Firestore security rules and the access allowlist
- App Check and the AI rate limit
- data sent to Google's Gemini API

## Things that are not vulnerabilities

- **The Firebase web configuration in the built app** (API key, project id). It is public by design. Access is controlled by security rules and App Check, and the key is restricted to the deployment's domains.
- **A signed-in, non-allowlisted account spending the AI free tier up to the rate limit.** This is a documented, accepted limitation ([ADR 0005](docs/decisions/0005-gemini-via-firebase-ai-logic.md)).
