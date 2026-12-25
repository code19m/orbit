# Orbit

Capture what you learn, shape it into cards with an AI teacher, and review it just before you forget.

> **Status: pre-alpha.** The product, learning model and architecture are specified. The app is not built yet.

## What it does

1. **Capture in two seconds.** Type or say a word, an idiom, a grammar rule or a study question. On Android, share selected text from any app. On a laptop, press ⌘K. Paste a list of questions and each line becomes an item.
2. **Process with an AI teacher.** Each item gets a draft card. The AI picks the senses that matter, gives the closest Uzbek and Russian equivalents (configurable) with a note on how they differ, shows the word family, writes examples about your own life, and splits questions that ask too much. You approve, edit, or ask it more.
3. **Practise when you want, for as long as you want.** FSRS scheduling brings each card back just before you would forget it. One tap starts, and you stop whenever you like; pick a topic if you want focus. Exercises get harder as memory gets stronger. No streaks, no quotas.

How Orbit teaches, and the research behind it: [docs/learning-model.md](docs/learning-model.md).

## Principles

1. Capture is instant; thinking happens later.
2. The AI proposes; you decide.
3. One card, one fact: understand together, practise apart.
4. Your time, your pace. No pressure, no guilt.
5. A feature ships only if it helps you remember more per minute.

## Stack

SolidJS 2 · TypeScript · Vite · installable PWA · Firebase (Auth, Firestore, AI Logic → Gemini, Hosting) · `ts-fsrs` · TinyASR in WebAssembly · Kobalte · plain CSS with design tokens.

There is no server code. The app talks to Firebase directly. It assumes an internet connection, and goes on without one for a while. See [docs/architecture.md](docs/architecture.md).

## Documentation

| Document | Answers |
|---|---|
| [PRODUCT.md](PRODUCT.md) | What Orbit is, for whom, and what it will not do |
| [docs/learning-model.md](docs/learning-model.md) | How items, cards, levels, scheduling and exercises work, and why |
| [docs/architecture.md](docs/architecture.md) | How the system is built |
| [docs/decisions/](docs/decisions/) | Why each hard-to-reverse choice was made |
| [docs/deploy.md](docs/deploy.md) | How to set up, deploy and update your own copy |
| [CONTRIBUTING.md](CONTRIBUTING.md) | How to work on Orbit |

## Privacy

Orbit stores your data in the Firebase project of whoever deploys it. When the AI drafts, changes or checks a card, the item text, its context sentence, your *About me* text, your questions to the AI and your practice sentences are sent to Google's Gemini API. On the free tier, Google uses this data to improve its products, and human reviewers may read it. Do not capture anything private.

Your voice stays on your device. When you speak into a text field, the device itself turns it into text. It downloads the speech model for that once, from Hugging Face or GitHub.

## Set up your own copy

Each copy of Orbit is a personal Firebase project on the free Spark plan, with no billing account, so it cannot create a bill. [docs/deploy.md](docs/deploy.md) walks you through every step: the Firebase project, sign-in, the database, the AI, App Check, the first deploy, and giving yourself access.

## License

[MIT](LICENSE) © 2026 Nuriddin Obidjonov, except the speech engine in [engine/](engine/): that is [TinyASR](https://github.com/dkaraush/tinyasr), under the GNU General Public License, version 3 or later. A built copy of Orbit contains it, so the copy is under that licence as a whole.
