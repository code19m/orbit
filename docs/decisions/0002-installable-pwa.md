# 0002. Ship as an installable PWA

- Status: Accepted
- Date: 2026-12-04

## Context

Orbit must run on an Android phone and a MacBook, with Windows and Linux as a bonus. It has one developer. Capture must work from other apps (sharing selected text). Practice must work offline. Pronunciation needs speech output, and voice input needs the microphone.

## Decision

Build one progressive web app, installable from the browser:

- Web Share Target (GET) for capture from other Android apps.
- Service worker precaching, so the app opens offline.
- `speechSynthesis` for pronunciation.
- `MediaRecorder` for voice input.

## Alternatives considered

- **Native Android plus native macOS:** two codebases for one person.
- **Flutter or React Native with desktop targets:** one codebase, but store or sideload distribution, signing on each platform, slower iteration, and a heavier toolchain. Its main advantage, deeper device access such as background audio, is not needed in v1.
- **Capacitor wrapper from day one:** adds a native build and release process before any native-only feature is needed.

## Consequences

- One deploy updates every device at once.
- No native "process text" menu on Android. If it becomes necessary, wrap the same app with Capacitor; that is not a rewrite.
- iOS share targets are not supported. The owner does not use iOS.
