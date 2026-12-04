# 0008. Offline-first data and a client-side draft queue

- Status: Accepted
- Date: 2026-12-04

## Context

The learner is often offline (metro, travel). Capture and practice must never wait for the network. AI drafting needs the network and, without a server ([ADR 0004](0004-firebase-only-backend.md)), can only run in an open client. The learner may have the phone and the laptop open at the same time.

## Decision

- **Firestore `persistentLocalCache` with the multi-tab manager.** The UI reads from listeners, which serve the cache offline. All writes are batched writes, never transactions, because transactions fail offline. The one exception is draft claiming, which is online-only by nature.
- **The service worker precaches the app shell**, so the app starts offline.
- **Draft queue:**
  - The state lives on the item (`draft.state`).
  - Any open client may claim a `pending` item in a transaction with a 90-second lease.
  - Expired leases and failed attempts (up to 3, with backoff) are retried.
  - At most two items are processed at a time.
- **Conflicts:** last write wins per document. Reviews are append-only.

## Alternatives considered

- **Our own IndexedDB store plus a sync engine:** full control, but a large and risky subsystem.
- **Background Sync or Periodic Background Sync in the service worker:** unreliable across browsers. The Firebase SDK cannot run AI calls there with the user's auth and App Check in a supported way.

## Consequences

- Capture and practice work fully offline; drafts appear when any client next comes online.
- The same card reviewed on two offline devices: the later sync wins the card state. Both reviews stay in the log. This is rare and harmless.
- Shared-text capture on Android opens the app, which starts the worker. Drafting usually finishes before the learner opens the Inbox.
