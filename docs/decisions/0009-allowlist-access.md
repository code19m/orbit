# 0009. Access through an allowlist

- Status: Accepted
- Date: 2026-12-04

## Context

Any Google account can sign in to a Firebase project. Orbit v1 is personal. Its data and its AI quota must belong to the owner, and the code is public, so the deployment must be safe even when everyone can read the rules.

## Decision

- An `access/{uid}` document grants access. It is created by hand in the Firebase console and is never writable by clients.
- Security rules allow `users/{uid}/**` only when `request.auth.uid == uid` and `exists(/databases/$(database)/documents/access/$(request.auth.uid))`.
- A signed-in account without access sees a clear "This copy of Orbit is private" screen with the steps to run your own copy.

## Alternatives considered

- **Email list hard-coded in the rules:** it leaks the owner's email in a public repository, and every change needs a redeploy.
- **Custom claims:** need the Admin SDK, which means a script or server, for one flag.
- **Open sign-up:** shares the owner's quota with strangers.

## Consequences

- Granting access is a console action plus the person's uid, and it is documented in the README.
- Each rule evaluation costs one extra document read. This is negligible at personal scale.
- AI Logic is not covered by this check (see [ADR 0005](0005-gemini-via-firebase-ai-logic.md)).
