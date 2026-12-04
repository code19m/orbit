# 0004. Firebase as the only backend

- Status: Accepted
- Date: 2026-12-04

## Context

Orbit needs:

- sign-in,
- storage that syncs between a phone and a laptop in real time,
- calls to an AI model without exposing a key, and
- hosting.

The owner does not want to build or run a server for a personal app.

## Decision

Use Firebase services directly from the client, with **no server code of our own**:

| Need | Service |
|---|---|
| Sign-in | Authentication (Google provider) |
| Data and sync | Cloud Firestore with realtime listeners |
| AI | AI Logic ([ADR 0005](0005-gemini-via-firebase-ai-logic.md)) |
| Abuse protection | App Check |
| Static files | Hosting |

Security lives in Firestore security rules, which are tested against the emulator.

## Alternatives considered

- **Supabase:** Postgres is pleasant, but calling Gemini would need our own Edge Function that holds the API key, and free projects pause after a week without use.
- **Own API (for example Go on Cloud Run) plus Postgres:** full control, but servers, migrations, auth and on-call for a one-person app.
- **Local-only (IndexedDB) with no cloud:** no phone ↔ laptop sync.

## Consequences

- No servers to run.
- Realtime sync between devices comes built in.
- Anything that must run without an open client (scheduled reminders, server-side AI checks) is impossible without Cloud Functions, which needs the Blaze plan. These features are out of scope for v1.
- Every deployment is one Firebase project. All signed-in accounts share that project's quotas.
- Vendor lock-in is accepted. The domain layer and the JSON export keep the data portable.
