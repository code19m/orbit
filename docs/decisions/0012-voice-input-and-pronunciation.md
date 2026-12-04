# 0012. Voice input through Gemini, pronunciation through device voices

- Status: Accepted
- Date: 2026-12-05

## Context

The owner wants to speak instead of type in every text field, and to hear English words in both American and British pronunciation.

The constraints:

- There is no server ([ADR 0004](0004-firebase-only-backend.md)) and no billing account ([ADR 0005](0005-gemini-via-firebase-ai-logic.md)).
- Offline use is normal ([ADR 0008](0008-offline-first.md)).
- The owner's speech mixes English, Uzbek and Russian, sometimes in one sentence.

The options, as of December 2026:

- **Gemini 3.5 Transcribe** (released August 2026) is Google's best speech-to-text model. It lists Uzbek, Russian and English, and it is free on the Gemini Developer API free tier. It is **not** available through Firebase AI Logic. Calling it from the browser would need a server or an API key shipped to the client.
- **Gemini Flash-Lite through Firebase AI Logic** accepts audio input in `generateContent`. That is the same model and the same path that Orbit already uses ([ADR 0005](0005-gemini-via-firebase-ai-logic.md)).
- **Gemini text-to-speech through Firebase AI Logic** (`gemini-3.8-flash-tts`) is stable and needs no billing. It controls the accent with a voice and a language code (`en-US`, `en-GB`). Every play is a network request.
- **Device voices** (`speechSynthesis`) are free, instant and offline. Chrome on Android and on macOS offers both `en-US` and `en-GB` voices.

## Decision

**Voice input**

- Every text field has a microphone button. It records a clip of at most 60 seconds with `MediaRecorder`. Chrome produces Opus in WebM, and Safari produces AAC in MP4.
- The `ai/` layer sends the clip inline to `AI_MODEL` (the Flash-Lite-class model) as a `transcribe` operation. The prompt asks for a verbatim transcript without filler words. Each language stays as spoken: Uzbek in Latin script, Russian in Cyrillic, English as English.
- The transcript goes into the field for the learner to check and edit. Nothing is saved until the learner saves it.
- **Offline capture:** a clip recorded offline in Capture is saved as an item with `source: "voice"`, and the audio is kept on the item document. The draft worker transcribes it before drafting, then deletes the audio. Everywhere else, the microphone is disabled offline and says why.

**Pronunciation**

- Device voices (`speechSynthesis`) play the audio, with one voice for each accent: `en-US` and `en-GB`.
- Each vocab card stores IPA for both accents, and both have a play button.
- The default accent is a setting (American by default). The voice for each accent is chosen per device, because each device has different voices.

## Alternatives considered

- **Gemini 3.5 Transcribe directly:** most accurate, but it needs a server (the Blaze plan) or an exposed API key. We revisit it when Firebase AI Logic supports it. The change stays inside `ai/`.
- **Live API with input transcription:** shows words in real time, but it is in preview, does not list Uzbek, has no voice activity detection in the web SDK yet, and needs raw PCM streaming. Too much complexity for clips of a few seconds.
- **Web Speech API (`SpeechRecognition`):** instant and free, but the language must be chosen before speaking, so mixed-language speech fails. Firefox does not support it, and quality differs by browser.
- **Gemini text-to-speech for pronunciation:** better voices, but each play needs the network and spends free-tier quota, so it does not work offline. Pre-generating audio at approval would need file storage, which Spark no longer offers. We revisit it if device voices prove too poor.

## Consequences

- Voice clips are sent to Google. On the free tier, Google may use them to improve its products. The README and Settings say so.
- Each transcription is one AI request, counted in the per-user limit of 20 requests per minute.
- A 60-second Opus clip is about 200 KB, well under Firestore's 1 MiB document limit. Security rules cap `items.audio` at 512 KB.
- Voice quality depends on the device. Settings has a test button for each accent. If a device has no voice for an accent, that accent's play button is hidden, and Settings explains how to add a voice.
- Pronunciation is not scored. A spoken answer in practice is graded from its transcript, the same way as typed text.
