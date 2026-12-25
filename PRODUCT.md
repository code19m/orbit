# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

Orbit is an installable progressive web app (PWA). The two primary devices are an Android phone and a MacBook. Windows and Linux work through desktop browsers. See [ADR 0002](docs/decisions/0002-installable-pwa.md).

## Stack

Decided with the owner: SolidJS 2, TypeScript, Vite, Firebase (Auth, Firestore, AI Logic, Hosting), `ts-fsrs`. Full rationale is in [docs/architecture.md](docs/architecture.md) and [docs/decisions/](docs/decisions/).

## Users

**Primary: the owner.** A software developer whose native language is Uzbek and who also reads Russian. They are learning English (vocabulary, idioms, grammar) and studying computer science (currently LLMs and agentic systems). They are a self-directed adult learner with no course or teacher.

- **Phone:** while reading and commuting.
- **Laptop:** during focused study.
- **Rhythm:** sessions are irregular, from three minutes to an hour.

**Secondary: other self-directed learners** who run their own copy of this open-source project. They do not drive v1 decisions.

## Product Purpose

Orbit helps a learner keep what they learn, with as little time and effort as possible. It does three things:

1. **Capture.** Save a word, phrase, grammar rule or study question in about two seconds, without leaving what you are reading.
2. **Process.** An AI teacher drafts a well-formed card: meanings, closest equivalents in the learner's languages, related forms, examples, or a key-point answer. The learner approves or adjusts it, and can talk to the AI about it.
3. **Practise.** Every card comes back just before it would be forgotten (FSRS scheduling). One tap starts, for all topics or one, and practice goes on for as long as the learner likes.

Success means two things. Items the learner chose to keep stay remembered at their target level. Capture never pulls the learner out of their reading.

## Positioning

- **AI drafts, the human decides.** The AI behaves like a teacher, not a dictionary. It picks the one or two senses that matter, gives the closest equivalent in each of the learner's languages with a note on where they differ, splits questions that ask several things, and suggests related items. Nothing becomes a card until the learner approves it.
- **Understand together, practise apart.** Related forms are shown together for understanding (*regard, regarding, regardless, with regard to*). Each one the learner chooses to keep is reviewed as its own card.
- **Two learning levels instead of vague priorities.** *Recognize* (understand it when you meet it) and *Master* (use it or explain it yourself) set the review direction, the exercise types and the memory target in the scheduler.
- **A tool, not a habit coach.** No streaks, quotas or guilt. Stopping at any time is fine.

## Operating Context

- **Capture moments.**
  - Reading on the phone: select text, then share it to Orbit from any app.
  - Watching or reading on the laptop: a quick-add field, reachable with ⌘K.
  - Moving existing study notes in: paste a list of questions; each line becomes one item.
  - Hands busy or typing slow: tap the microphone in a text field and speak English, Uzbek or Russian, also in one sentence.
- **Processing moments.** Whenever the learner has attention to spare. Drafts are already generated, so approving a card can take one tap.
- **Practice moments.** A few free minutes, or an hour. One tap starts, optionally for one topic, and the learner stops at any card. The most urgent cards come first, so a short session is never wasted.
- **Connectivity.** The learner studies where internet is available, on a phone whose connection comes and goes. Capturing, checking drafts that are ready and practising never wait for it. The rest needs a connection.

## Capabilities and Constraints

**v1 capabilities**

- Capture: quick add, Android share target, paste many, optional context sentence and source.
- Voice input in text fields: speak, see the words come, check them, save. The device writes them down itself, after one download, so it also works without a connection ([ADR 0021](docs/decisions/0021-voice-input-on-the-device.md)).
- Pronunciation in American and British English, with IPA for both on the AI's cards. On a card the learner writes, IPA is optional.
- Item kinds: **vocabulary** (word, phrase, idiom, phrasal verb), **grammar** (a rule) and **question** (a self-made study question).
- Inbox: each new item gets an AI draft. The learner can approve, edit, re-draft, ask the AI, change the kind, pick related items to learn too, choose a level, and set a question's topics. The oldest items come first.
- Practice:
  - One button, at any time, with no length to choose: due cards first, then a few new cards at once, then cards that are not due yet ([ADR 0018](docs/decisions/0018-practice-without-a-length.md)). An optional topic filter.
  - Exercises that grow with memory strength: recognize, recall, fill the gap, use it in a sentence (AI-checked), apply a rule, answer a question.
  - Two-button grading: *Forgot* and *Remembered*.
- Topics: one list. Words and grammar are always *English*; study questions get topics that the learner adds in Settings, and the AI only chooses from that list ([ADR 0019](docs/decisions/0019-topics-from-one-list.md)).
- Library: search, filter by kind, topic, level and state; edit or archive.
- Settings: translation languages (default Uzbek and Russian, ordered, configurable), *About me* for personalised examples, memory targets per level, how many new cards to learn at once, default accent and voices, voice input, theme, and the list of topics.
- Export of all data as JSON.

**Constraints**

- No server code of our own. The client talks to Firebase directly ([ADR 0004](docs/decisions/0004-firebase-only-backend.md)).
- One Firebase project per deployment. All usage counts against that project's quotas, not against users' own accounts.
- v1 allows only allowlisted accounts ([ADR 0009](docs/decisions/0009-allowlist-access.md)).
- Free tiers only (Firebase Spark plan, no billing account). The deployment cannot spend money.

**Terminology:** Item, Kind, Card, Inbox, Draft, Topic, Level (Recognize or Master), Session, Review. See [docs/learning-model.md](docs/learning-model.md).

**Out of scope for v1:** reminders and notifications, word-list import from other apps, statistics charts, a desktop browser extension, other study languages, Quran memorisation, multi-user features, notes or long-form documents.

## Brand Commitments

- **Name:** Orbit. Items circle back to you, a little further out each time.
- **Voice:** plain, calm, precise English, in short sentences a non-native reader understands on the first read. No hype, exclamation marks, emoji or guilt. Explain a term the first time it appears.
- **License:** open source. Orbit's own code is under MIT. The app as it is built is under the GPL, version 3 or later, because its speech engine is ([ADR 0021](docs/decisions/0021-voice-input-on-the-device.md)).

## Evidence on Hand

- The owner's real study material: LLM and agentic-systems questions (for example *Why is a model API considered stateless?*) and real vocabulary (*regard*, *meticulous*, *put off*, *take for granted*). Use these as fixture and demo content.
- **No users, testimonials, usage metrics or benchmarks exist.** Never invent any.

## Product Principles

1. **Capture is instant; thinking happens later.** Capture asks nothing that can wait.
2. **The AI proposes; the learner decides.** No card exists without approval, and every AI output can be edited.
3. **One card, one fact.** Understand related things together; review them apart.
4. **Respect the learner's time and autonomy.** The learner sets the pace. Orbit never pressures, counts missed days or hides how it decides.
5. **A feature must earn its place in retention per minute.** If it does not help people remember more for the same time, it does not ship.

## Accessibility & Inclusion

- WCAG 2.2 AA as the floor.
- UI copy readable by non-native English speakers. Translations exist on cards, not in the UI.
- Full keyboard operation on desktop, with visible focus.
- Touch targets of at least 44 × 44 px.
- `prefers-reduced-motion` is honoured: motion becomes fades or nothing.
- Screen-reader names for every control, and live-region announcements for practice feedback.
