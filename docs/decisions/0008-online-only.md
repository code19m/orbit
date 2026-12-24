# 0008. Assume a connection, and draft in the open app

- Status: Accepted. Amended by [0015](0015-library-search-follows-every-item.md), [0016](0016-first-grade-wins.md) and [0020](0020-keep-what-the-learner-waits-for.md)
- Date: 2026-12-05

## Context

The owner learns where internet is available and does not need Orbit to work offline.

Offline-first support has a real cost: a persistent cache, queued writes, conflict rules, an offline fallback for every AI feature, and tests for each of them.

Two other facts still hold:

- AI drafting needs the network. Without a server ([ADR 0004](0004-firebase-only-backend.md)), it runs only in an open client.
- The phone and the laptop may be open at the same time.

## Decision

- **A connection is assumed.** Orbit does not promise offline use. When the connection drops, a banner says so. Actions that write data or call the AI are disabled until the connection returns.
- **Firestore with its default memory cache.** There is no persistent cache and no multi-tab manager. Realtime listeners keep the phone and the laptop in step.
- **Multi-document writes are atomic.** A write that changes several documents is one batched write, or a transaction when it must read first.
- **The service worker only precaches the app files**, so the app starts fast and updates cleanly. It serves no data.
- **Draft queue:**
  - Drafting starts right after capture.
  - Items left `pending` (for example, the app was closed too early) or `failed` are retried when the app opens: up to 3 attempts, with backoff.
  - A client claims an item in a transaction with a 90-second lease, so the phone and the laptop never draft the same item twice.
  - At most two items are drafted at a time.
- **Conflicts:** last write wins per document. Reviews are append-only.

## Alternatives considered

- **Offline-first** (persistent cache, queued writes, offline capture and practice): the first plan. The owner rejected it: internet is available where they learn, and offline support adds sync, conflict handling, fallbacks and tests for little benefit.
- **Background Sync in the service worker:** unreliable across browsers, and it cannot make AI calls with the user's sign-in and App Check.

## Consequences

- Less code and fewer states. Voice clips are never stored, and transactions are allowed where they help.
- Without a connection, Orbit cannot be used. A practice session pauses until the connection returns.
- Each start loads data from the network. Screens query only what they show (due cards, the Inbox, one page of the library), so start-up stays fast.
- Sharing text to Orbit on Android opens the app, and drafting starts at once.
- Two devices grading the same card at the same moment would conflict. The later write wins the card state, and both reviews stay in the log. Accepted. Amended by [ADR 0016](0016-first-grade-wins.md): the first stored grade wins, and the later one is not stored.
