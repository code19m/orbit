# 0002. Ship as an installable PWA

- Status: Accepted
- Date: 2026-12-04

## Context

Orbit must run on an Android phone and a MacBook, with Windows and Linux as a bonus. It has one developer. Capture must work from other apps (sharing selected text). Practice must work offline. Driving mode needs speech output and a screen that stays on.

## Decision

Build one progressive web app, installable from the browser:

- Web Share Target (GET) for capture from other Android apps.
- Service worker precaching, so the app opens offline.
- `speechSynthesis` for audio.
- Screen Wake Lock API for driving mode.

## Alternatives considered

- **Native Android plus native macOS:** two codebases for one person.
- **Flutter or React Native with desktop targets:** one codebase, but store or sideload distribution, signing on each platform, slower iteration, and a heavier toolchain. Its main advantage, background audio with the screen locked, is not needed in v1.
- **Capacitor wrapper from day one:** adds a native build and release process before any native-only feature is needed.

## Consequences

- One deploy updates every device at once.
- No audio with the screen locked, and no native "process text" menu on Android. If either becomes necessary, wrap the same app with Capacitor; that is not a rewrite.
- iOS share targets are not supported. The owner does not use iOS.
