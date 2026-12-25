# 0021. Write down speech on the device, with TinyASR

- Status: Accepted
- Date: 2026-12-24

## Context

The owner found voice input not usable at all. They asked to rethink it from the start, around TinyASR, the speech recognition that Telegram published in December 2026, and to make sure that it knows which language is spoken. They speak English, Uzbek and Russian, sometimes in one sentence.

[ADR 0012](0012-voice-input-and-pronunciation.md) recorded a clip of up to 60 seconds, sent it to Gemini and waited for the whole answer. So:

- The learner saw nothing while they spoke. The words came after the upload and the answer, all at once.
- Each clip was an AI request. It used up the same limits as the drafts, and needed a connection, which capturing and practising no longer do ([ADR 0020](0020-keep-what-the-learner-waits-for.md)).
- Each clip went to Google, which may use it on the free tier.

[TinyASR](https://github.com/dkaraush/tinyasr) is a library in Rust that runs in the browser as WebAssembly and writes words down while they are spoken. It has models of 30 to 39 MB, each for one or a few languages. It is under the GPL, version 3 or later, and so are the models.

## Decision

- **The device writes down what the learner says, with TinyASR.** The words come into the field while they speak, for them to check. Nothing that is said leaves the device. Gemini no longer hears anything.
- **The models are one download, when the learner asks for it.** The first tap on a microphone shows the size and a button. The models come from Telegram's own repository on Hugging Face, or from the source repository on GitHub when that fails: a fixed version, checked by its hash. They stay on the device until the learner removes them, also after signing out, as they hold nothing about anyone.
- **As few models as hear English and the learner's translation languages.** For English, Uzbek and Russian that is one, 36 MB with the voice detector. Every language that Settings offers has one.
- **No step guesses the language first.** The model for Uzbek hears Uzbek, Russian and English at the same time and writes each in its own letters, also in one sentence. Where no single model hears all the languages of a field, each of them hears the whole of what was said, and the words that are likeliest as speech are written. A field with one language, such as a card's term, listens for that one only. The mode for English alone can take a strong accent for another language and write nothing. Then the mode for all three hears that part.
- **English leans on a list of 119,000 words** (common words, software terms, names of countries). Orbit is about English words, often said alone and with an accent, which is the hardest thing to hear. A word that is not on the list must be said more clearly.
- **The engine is built from TinyASR's source with a small patch**, in `engine/`, and the built files are in the repository. So nobody needs Rust to work on Orbit or to deploy it.
- **The licences stay apart.** `engine/` is under the GPL; Orbit's own code stays under MIT, which may be combined with it. The app that contains both is under the GPL as a whole, so it ships the licence and says where its source is (Settings, Voice input), in every browser, as every visitor gets the engine with the app. Only `platform/` may import from `engine/`.

This replaces the voice input part of ADR 0012. Pronunciation stays as decided there.

## What was measured

With the engine that Orbit ships, spoken live. The words alone and most sentences were spoken by computer voices, as there are few free recordings of them; the Uzbek sentences of the first row are people.

| What was said | Result |
|---|---|
| Uzbek, 12 sentences read by people | 13% of the words wrong |
| Uzbek, 30 sentences | None wrong |
| Uzbek, 119 words and short phrases | 116 right |
| Russian, 32 sentences | 5% of the words wrong |
| Russian, 60 single words | 40 right |
| Uzbek with English in it, 16 sentences | 8% of the words wrong |
| A sentence in one language and then one in another, half a second or less between them, 96 pairs | 5% of the words wrong, no sentence missing |
| English, 64 sentences | 6% of the words wrong |
| English, 120 phrases | 96 right |
| English, 320 single words | 202 right |
| English in an Uzbek voice, 30 sentences | 26% of the words wrong, no sentence missing |
| English in an Uzbek voice, 30 single words | 14 right |
| A long "uhh" or "hmm" before, in or after a sentence, 104 recordings | 16% of the words wrong. 31 got one to three words that nobody said, such as "oh" |
| 80 noises, such as a cough, a laugh or a door | No words |

## Alternatives considered

- **Keep Gemini, and record better:** the wait, the limits and the upload stay.
- **Telegram's language detector** (tinylid, 4 MB), which TinyASR asks for before it writes anything. It was right on whole sentences, but wrong on 20 of 30 English words and 14 of 30 English sentences that were said with an accent. It also names one language for the whole, so a sentence that mixes two comes out wrong.
- **The browser's own speech recognition:** the reasons of ADR 0012 stand. It wants to know the language before the learner speaks.
- **Models on Firebase Hosting:** the free plan has [360 MB of transfer a day](https://firebase.google.com/pricing), which is ten downloads.
- **Models with the app itself:** 36 MB for everyone, also for those who never speak.
- **Build the engine in CI:** every contributor and every deploy would need Rust, for files that hardly ever change.

## Consequences

- The first words show about half a second after the learner starts. Voice input works without a connection, and uses no AI requests.
- A slow device shows the words later. This was played with four recordings of four minutes, in three languages and without a pause. Where the engine reads ten times as fast as people speak, the last words came 1 second after the end. At three times it was 6 seconds, and at less than twice (1.7) 24 seconds. After one or two sentences it was 1, 4 and 7 seconds. At each speed about 1% of the words were left out, never four in a row.
- It is not perfect, and the learner checks before anything is saved. What goes wrong most: a single English word, above all with a strong accent, and words that sound the same ("write" and "right"). A long "uhh" can come out as "Oh". A learner who says only "musiqa" (music) finds nothing written, because the model writes that word for a cough too.
- With some choices of languages the words come only at the end (Decision, no step guesses). The microphone then stays on for one minute at most, as each model has all of it to hear again.
- One model takes 100 to 150 MB of memory while the learner speaks, and for three minutes after. Three took 193 MB.
- It needs Chrome 116, Firefox 124 or Safari 17.4 (2024) or later. Other browsers show no microphone. It was tried in Chrome and Chromium so far; deploy.md says how to try it on other devices.
- The browser may remove the models when the device is full, and Safari does after 7 days of use without a tap, a click or a key press on the page, but not for an installed app. Then the microphone offers the download again.
- Whoever gives others a copy of the built app, changed or not, must offer them its source. A website that runs it gives every visitor a copy.
- A new version of TinyASR is a change of `engine/` and of the hashes in `models.ts`, and what it hears must be measured again ([engine/README.md](../../engine/README.md)).
- `tests/e2e/voice.spec.ts` speaks three languages into the app, with the real engine and model, on every pull request.
