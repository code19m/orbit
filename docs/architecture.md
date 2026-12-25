# Architecture

How Orbit is built. This is a living document: change it in the same pull request as the code it describes. Decisions that are hard to reverse get an [ADR](decisions/).

- Status: accepted for v1, and implemented.
- Related: [PRODUCT.md](../PRODUCT.md), [learning-model.md](learning-model.md)

## 1. Constraints that shape everything

| Constraint | Consequence |
|---|---|
| No server code of our own ([ADR 0004](decisions/0004-firebase-only-backend.md)) | All logic runs in the client. Firebase enforces security. Background AI work happens while the app is open. |
| A connection is assumed ([ADR 0008](decisions/0008-online-only.md)), but it is far away ([ADR 0020](decisions/0020-keep-what-the-learner-waits-for.md)) | Firestore is the source of truth, and the UI follows it through realtime listeners. The device keeps what the learner would otherwise wait for: a start shows the last lists at once, and capturing, approving and practising go on while a save is on its way or the connection is gone. Everything else then waits, and says so. |
| One personal Firebase project, Spark plan, no billing account ([ADR 0005](decisions/0005-gemini-via-firebase-ai-logic.md)) | Usage cannot cost money. Quotas are the project's quotas, shared by every signed-in account. |
| Android phone and MacBook first ([ADR 0002](decisions/0002-installable-pwa.md)) | Installable PWA, a share target, touch and keyboard both first-class. |
| Learning rules are the product ([learning-model.md](learning-model.md)) | Scheduling, the order of practice, exercise choice and grading live in a pure, fully tested domain layer. |

## 2. System context

```mermaid
flowchart LR
  subgraph Device["Learner's device"]
    PWA["Orbit PWA<br/>SolidJS · service worker"]
    TTS["Device voices<br/>en-US · en-GB"]
    ASR["Speech engine<br/>microphone · TinyASR"]
    PWA --- TTS
    PWA --- ASR
  end
  subgraph Firebase["Firebase project (owner's)"]
    Hosting["Hosting<br/>static files"]
    Auth["Authentication<br/>Google sign-in"]
    FS[("Cloud Firestore<br/>+ security rules")]
    AC["App Check<br/>reCAPTCHA Enterprise"]
    AIL["AI Logic proxy"]
  end
  Gemini["Gemini Developer API"]
  Models["Speech models<br/>Hugging Face, or GitHub"]
  PWA -->|app shell| Hosting
  PWA -->|ID token| Auth
  PWA <-->|realtime sync| FS
  PWA -->|attestation| AC
  PWA -->|prompts| AIL --> Gemini
  PWA -->|one download, on request| Models
```

Firebase AI Logic is a Google-run proxy. It keeps the Gemini API key out of the client and checks App Check tokens.

## 3. Domain model

```mermaid
erDiagram
  USER ||--o{ ITEM : owns
  USER ||--o{ TOPIC : owns
  ITEM ||--|{ CARD : "has 1..2"
  ITEM |o--o{ ITEM : "parent of (siblings)"
  CARD ||--o{ REVIEW : "logged by"
  ITEM }o--o{ TOPIC : "tagged with"
```

### Item

One thing to remember. Its lifecycle:

```mermaid
stateDiagram-v2
  [*] --> inbox: capture
  inbox --> active: approve (creates cards)
  inbox --> archived: discard
  active --> archived: archive (cards suspended)
  archived --> active: restore (approved before)
  archived --> inbox: restore (never approved)
```

Approval happens once. After it, the rules keep `approvedAt` and `kind` as they are and `content` a map, archived too, the item never returns to the Inbox, and it cannot be deleted, because it has cards.

| Field | Type | Notes |
|---|---|---|
| `id` | string | Firestore id |
| `kind` | `"vocab" \| "grammar" \| "question"` or null | Null in the Inbox until the learner picks one or approves the AI's draft; changeable before approval |
| `lang` | BCP 47 code | Language of the studied text. `"en"` in v1. Kept so Arabic or another language costs nothing later |
| `text` | string ≤ 2,000 | As captured, trimmed. Spoken words are stored as the learner checked them |
| `source` | `"text" \| "voice" \| "share"` | How it was captured |
| `context` | `{ sentence?, source? }` | Optional; `source` is a URL or title |
| `topicIds` | string[] ≤ 10 | Set at approval: `["english"]` for a word or a grammar rule, and topics from the learner's list for a question (Topic, below). No repeats and no empty ids. A damaged id is dropped when read, so the item still shows, and every change writes the cleaned list back |
| `status` | `"inbox" \| "active" \| "archived"` | |
| `draft` | `Draft` | See below. "Draft again" exists only in the Inbox; after approval the draft is kept as a record of how the card was made. A card the learner wrote themselves (Write it yourself, [screens.md §6](screens.md)) is approved the same way, so its draft stays as it was: failed, waiting or still being drafted, with no proposal, or ready with the AI's proposal when the learner kept their own card instead. The draft worker writes only the draft of an Inbox item, so an attempt that ends after the approval changes nothing |
| `content` | `VocabContent \| GrammarContent \| QuestionContent` | The approved card content. A stored content that no longer passes its schema reads as null: the Inbox offers "Draft again", and an approved item shows a plain notice. An edit in the Library replaces it (`updateContent`: one transaction that refuses another kind and an item never approved, and returns the content it replaced, which Undo stores again). Nothing stored elsewhere is derived from it (the cards copy only the kind, topics and sibling group; search, titles and pronunciation read it when shown), so an edit changes the item alone |
| `contentVersion` | integer | The shape version of `content`, 1 in v1, so a later version can migrate old content |
| `level` | `"recognize" \| "master"` | Set at approval |
| `parentId` | string? | Set when created through "learn this too". The parts of a split question keep the question's |
| `siblingKey` | string | `parentId ?? id` at capture; groups siblings for burying. The parts of a split question keep the question's, which may name the question they replaced |
| `createdAt`, `updatedAt`, `approvedAt` | timestamp | `createdAt` never changes; `approvedAt` is null until approval |

**Draft** (`item.draft`):

- `state`: one of `pending`, `generating`, `ready`, `failed`.
- `claimId`: a random id for the current attempt. A device stores its result only while the claim is still its own.
- `leaseUntil`: when a `generating` claim expires.
- `retryAt`: when a `failed` draft may be tried again automatically; null when no automatic attempt is left.
- `attempts` and `error`: retry bookkeeping.
- `revision`: goes up by one each time the draft is restarted (edit, kind change, Draft again, Retry), so a restarted draft never looks like an earlier state, such as a new item's. Approval names the revision the learner saw, and is refused when the stored one differs.
- `proposal`: the AI output, validated against the kind schema.
- `model`, `promptVersion`, `generatedAt`: provenance of the proposal.

### Card

One reviewable fact with its own schedule ([ADR 0007](decisions/0007-items-cards-levels.md)).

| Item | Level | Cards |
|---|---|---|
| vocab | recognize | `recognize` |
| vocab | master | `recognize`, `recall` |
| grammar | either | `apply` |
| question | either | `answer` |

| Field | Notes |
|---|---|
| `itemId`, `template` | |
| `fsrs` | The `ts-fsrs` v6 card state for the FSRS-7 model: `dueAt`, `lastReviewAt`, `stability`, `stabilityFast`, `difficulty`, `state`, `scheduleStatus`, `scheduledDays`, `learningStep`, `reps`, `lapses`. Its `cardId` is the card's document id, `{itemId}-{template}`. The id seeds the interval fuzz, so scheduling is repeatable, and approving twice cannot create duplicate cards |
| `retention` | The desired retention (memory target) the card's last review used: the target of the item's level in Settings at that review, written with the grade in the same transaction. A card never reviewed has the target of its level when it was created. Grading does not read this field: it takes the target from the item's level and Settings at the time, so a new level or target applies to every card from its next review (learning-model.md §4). Changing the item's level, topics or status leaves it as it is |
| `topicIds`, `kind`, `siblingKey` | Copied from the item, because Firestore cannot join. Kept in sync by the item repository in the same batch |
| `suspended` | true while the item is archived |
| `rotation` | Index of the next example or prompt to show (encoding variability) |
| `createdAt` | When the card was created, at approval. New cards are introduced in this order. Never changes |

### Review

Append-only log: `cardId`, `itemId`, `rating` (1 = Forgot, 3 = Remembered), `exercise`, `reviewedAt`, `elapsedMs`, `before` (`{ s, d, r }` before the review), `sessionId`, `device`. It is used for future FSRS parameter optimisation and the export. Its id is made on the device, once for each showing of a card (`newReviewId`), so a grade saved again after a lost answer is stored once.

### Topic and settings

- **Topic:** `{ id, name, createdAt }`, with a name of 1–40 characters. One flat list of at most 20 topics, which the learner keeps in Settings; nothing else makes a topic ([ADR 0019](decisions/0019-topics-from-one-list.md)). The rules live in `domain/topics.ts`:
  - *English* (`topics/english`) is always on the list, also before it is stored, and has everything that teaches English: an approved word or grammar rule gets it and nothing else (`topicIdsFor`). It cannot be renamed or deleted.
  - A topic the learner adds has an id that starts with `list-`. A question gets such topics, or English, or none. A topic with any other id is from a version before the list, and the app moves it (Large writes, below).
  - The AI sees the names on the list, and only for a question. They are the `enum` of the answer's schema, and the Inbox looks each suggested name up, as the list may have changed since the draft.
  - Names are stored in one Unicode form (NFC) and with the apostrophe as typed. Names that differ only in case, spaces, that form or the apostrophe are the same topic (`domain/topics.ts`): voice input or paste can bring "é" as "e" plus an accent, and keyboards type the apostrophe in "O‘zbek" in several ways.
- **Settings:** stored on the user document as `settings`, next to `updatedAt` (the time of the last change). A change names only the fields it changes; empty groups are left out, because a merged write would store them as empty maps. Each field falls back to its default when it is missing or damaged:
  - `translationLanguages` (ordered, 0–3, default `["uz","ru"]`)
  - `aboutMe` (≤ 500 characters)
  - `retention` (`{ recognize: 0.85, master: 0.92 }`)
  - `session` (`{ newCards: 0 | 5 | 10 | 20 }`, default `{ newCards: 10 }`): how many new cards are learned at once. Earlier versions also stored `minutes`, which nothing reads now ([ADR 0018](decisions/0018-practice-without-a-length.md))
  - `accent` (`"us" \| "uk"`, default `"us"`) and `speechRate`. The voice for each accent is chosen per device and kept in local storage, because devices have different voices
  - `theme` (`system \| light \| dark`)

### Firestore layout

```text
access/{uid}                       allowlist entry, written only from the console
users/{uid}                        profile and settings
users/{uid}/items/{itemId}
users/{uid}/cards/{cardId}
users/{uid}/reviews/{reviewId}
users/{uid}/topics/{topicId}
```

**Indexes** (in `firestore.indexes.json`):

- `cards(suspended, fsrs.state, fsrs.dueAt)`: studied cards that are due (`fsrs.state` 1–3)
- `cards(suspended, fsrs.state, createdAt)`: the next new cards (`fsrs.state` 0)
- `cards(suspended, fsrs.state, topicIds contains, createdAt)`: the next new cards of one topic
- `cards(suspended, fsrs.dueAt)`: cards that are not due yet
- `cards(suspended, topicIds contains, fsrs.dueAt)`: cards of one topic that are not due yet
- `items(status, createdAt desc)`: the Inbox and the Library. The Inbox shows the oldest first: `inboxStream` follows all of it, so it asks as the Library does and turns the list around, which needs no second index. Captures saved together (Paste many, Learn this too) are stored 10 ms apart in time, and the parts of a split question 1 ms apart, so each group keeps its order. Groups that an earlier version saved have no such order

The topic filter runs on the client over the due cards, so it needs no index of its own. New cards and cards that are not due yet come from their own queries for a topic session, because those lists are cut. The draft worker finds its work in the Inbox listener. The search for a word without a topic (`hasWordWithoutTopic`) only compares for equality, which Firestore answers from its automatic indexes.

**Read budget.** The Spark plan allows 50,000 document reads a day, and a listener reads every matching document when it starts. So practice follows two small queries, not the whole library, and reads the rest as a session gets to it (`createDeck` in `features/practice/deck.ts`):

- studied cards due before a horizon (the end of tomorrow), soonest first. The horizon is fixed when the listener starts, so a new listener starts when the day changes. It reaches a day further than today needs, so that yesterday's copy of the list (§4, State) still holds every card due today;
- the first page of new cards, oldest first, at most `NEW_CARDS_LIMIT` (50). At most 20 new cards are learned at once and a session shows one card per sibling group, and a Master word's two cards are siblings, so 40 usually cover them; 10 more leave room for cards whose sibling was shown before. A card leaves the page once it is reviewed, and the next one takes its place. Big sibling groups ("Learn this too") can fill the page with cards a session cannot show, so then practice reads further pages with `newCardsAfter`, at most four (200 cards). Today reads only the first page, and marks a full one: "50+".
- the items of the next ten cards, read from the server when fewer than five cards are left in the queue (`readItems`). A session therefore reads at most one item per card it shows, a few ahead of the learner, and never from a partial cache;
- the items of the first 20 cards and of the next 20 that come due after them, read ahead while Today is open (`comingItems`), so that practice opens at once. Each is read once for as long as the device keeps it, which is the last 100 items read (`data/practice-items.ts`);
- cards that are not due yet, 100 at a time, soonest due first (`cardsAhead`), once no due or new card is left. Within a page, the ones closest to being forgotten come first. Today reads a single one, and only when neither list has a card and the device keeps no item of the topic, to know whether there is anything to practise;
- each grade reads two documents in its transaction: the card and the review id (§7, two devices grade the same card).

New cards are due at once, so without this split an unstudied backlog would be read again on every app start. Pages of cards (`cardsAhead`, `newCardsAfter`) are read from the server, so without a connection a read fails, and practice goes on with the cards this device keeps, instead of taking a partial cache for the whole list. A damaged card is left out of its page but counts as read, so the cards behind it are still found. Features keep the Library's item listener alive for the app session, instead of reading it again on every visit to a screen.

The Library ([ADR 0008](decisions/0008-online-only.md): one page of the library) follows one page per status, newest first, with one item more than it shows to know whether older ones follow (`libraryStream`). The archived page opens when the learner chooses Archived, or when the active list without a search or filter is empty, to tell an empty Library from one with archived cards; if that read fails, the empty list shows as usual. Show more on a list without search or filters doubles the page: a new listener, which reads its whole result once. So plain paging reads about twice the page length in all: twice the rows shown when the page is full, and up to four times right after a doubling (150 rows shown have read 454 documents). Search and filters run on the client over the page. One that finds fewer matches than its rows follows every item of the status instead, the one exception to ADR 0008's one page ([ADR 0015](decisions/0015-library-search-follows-every-item.md)): the page's listener becomes one for the whole status. That reads about one document per item of the status when the search starts, and again on each reconnect while the listener is open, because without offline persistence a listener that reconnects is billed as a new query. While it is open, other searches, filters and Show more in that status read nothing more. It stays open only while a search or filter needs it: once they are cleared, or the learner leaves the Library (the list, or an item opened from it), the status goes back to a page after 30 seconds (`LET_GO_AFTER_MS`), long enough for the rows the list without filters shows, which reads that page once. A search within those 30 seconds reads nothing more. Until a new page arrives, the list keeps the page it has, and a search typed meanwhile shows its matches there. Each row's next due time comes from its item's cards, followed in groups of up to 30 items, the most one `in` query allows (`itemsCardsStream`), for the rows on screen. A group stays open while a screen shows one of its items, and the item screen uses the same groups. When no screen shows them, the four most recently shown groups stay open, so going back to a list of up to 120 rows or clearing a search reads nothing again; older ones close (`IDLE_CARD_GROUPS`). The list lets go of its groups before the item screen takes its own, so from a longer list, Back reads some cards again. The page listeners open on the first visit to the Library and stay open while signed in (`LibraryProvider`, `features/library-session/session.tsx`); each later change to an item they follow reads that item again. The item screen follows its one item while it is open.

**First values.** A list listener's first snapshot can come from the local cache, which holds only the documents other listeners follow, so it can be an incomplete list. `snapshotStream` and `queryStream` (`data/live.ts`) therefore wait for the server's first answer, and after that pass on a snapshot only when documents changed, not for metadata-only changes. One item (`itemStream`) is followed the same way, as a query for its id, so an item missing from the cache never reads as gone. The settings (`settingsStream`) wait for the server too: from a cache that does not hold the user document they would read as the defaults, and a change made from them, such as a language list, would replace the learner's own. After that, they are passed on only when they changed. A listener started without a connection sends nothing until the connection returns; what this device saw last shows meanwhile (§4, State).

**Large writes.** Firestore allows 20 document access calls (`exists()`, `get()`, `getAfter()`) in the rules of one batched write or transaction, and counts each write's calls separately, even when they read the same document. Over the limit, the whole batch is refused. Every write to an item or card makes one call, the allowlist check, so a batch of 200 new items would be refused. The emulator does not enforce this limit, so the emulator tests cannot catch it.

- Writes that can grow (Paste many, deleting a topic) go in batches of `WRITES_PER_BATCH` = (20 − 5) / 1 = 15 writes (`data/batch.ts`): the limit, less a margin of 5 calls, divided by the calls per write. A change to the rules that adds an access call must update this count.
- Each batch is all or nothing. The items of Paste many are independent, so when a later batch fails, the earlier ones stay saved and a `PartialSaveError` tells the app how many lines were saved. When the first batch fails, nothing was saved and the original error is passed on.
- Deleting a topic reads the tagged items and cards from the server (`getDocsFromServer`), never from the cache, which without a connection holds only some of them. It changes each item together with its cards in one batch, so they never disagree about the topic, and removes the topic document after them, so repeating an interrupted delete finishes it. A delete that changed some items and then stopped fails with `UnfinishedDeleteError`, also when only the topic document could not be deleted; one that changed nothing passes on the original error. It reports after each batch how many items have lost the topic, for the progress in Settings. Before it, Settings counts the topic's items with an aggregation query (`countTopicItems`), which costs one read for each 1,000 items instead of one per item.
- A delete and an approval at the same time: an approval or a change of topics takes its topic ids from the list on screen, which may be old. So it reads those topics in its transaction (`stillListed`), and leaves out one that was deleted. When the topic is deleted after that read, the commit fails and Firestore runs the transaction again. That leaves one window: an approval that commits after the delete read the tagged items, but before it deleted the topic. So, once the topic is deleted, the delete reads the tagged items again and removes the topic from them. If this last pass fails, the topic is still deleted, as asked; the ids left behind name no topic, so no screen shows them, and an item drops them the next time its topics change.
- Moving old topics to the list ([ADR 0019](decisions/0019-topics-from-one-list.md)): when the app starts and finds a topic from before the list, no stored *English*, or an approved word without a topic, it runs `moveToTopicList` in the background (`app/topic-clean-up.ts`), at most once per start. After the first move, only an earlier version of the app, still open on another device, can store such a topic or word. It reads the topics, items and cards once from the server, changes only the documents that do not match the list, each item in one batch with its cards, then deletes the old topics, and stores *English* last. A move that stopped therefore starts again the next time the connection returns, or at the next start at the latest, and one that has nothing left to do writes only *English*. Every change is right whatever else was written meanwhile (English for a word, `arrayRemove` for a question), so it takes nothing from a change the learner makes while it runs.
- Transactions stay below the limit: approval writes one item and at most two cards, so 3 calls. It also reads the topics it was given (at most 10); each read is checked by the read rules on its own, and the commit only asks the server to check that they did not change, which writes nothing. A split creates at most 6 questions (`splitItem` refuses more) and deletes the one it replaces, so 7 calls, and the Inbox never holds both or neither. Learn this too creates at most 12 items (a word family's limit), each only if its id is still free, so 12 calls: the ids are made once per approval, and saving again after an error never adds a word twice. A grade writes one card and one review, so 2 calls.
- Current Firestore documentation lists no limit on the number of writes in a batch; the access calls are the binding limit.
- **Check once on a real project**, because the emulator cannot: a Paste many of 200 lines saves every line, approving, archiving and restoring a Master word work, and so does approving a question with 10 topics.

## 4. Client architecture

### Layers and dependency rule

```mermaid
flowchart TB
  app["app/ · shell, routes, providers"] --> features
  features["features/ · capture, inbox, practice, library, settings, auth"] --> ui & data & ai & platform & domain
  ui["ui/ · design-system components"] --> styles["styles/ · tokens, motion"]
  data["data/ · Firebase, repositories"] --> platform & domain
  ai["ai/ · prompts, schemas, worker"] --> domain
  platform["platform/ · speech, voice input, connectivity, device prefs"] --> domain & engine
  engine["engine/ · the built speech engine"]
  domain["domain/ · pure TypeScript, no I/O"]
```

- **`domain/` imports nothing** from other layers, the DOM or Firebase. It owns the types, the FSRS adapter, the order of practice, exercise selection, answer matching and draft validation. Time and randomness are injected. Target: 100% branch coverage.
- **`data/` is the only layer that imports `firebase/*`.** Repositories expose typed reads as subscriptions (`Source<T>`, fed by `onSnapshot`), which features turn into Solid values with `live()` (Solid 2's `from()` inside a memo: the first read waits in `<Loading>`, a failure goes to `<Errored>`), and intent-named writes (`approveItem`, `recordReview`). Every document is validated on read (`data/schemas.ts`); a damaged one is left out and reported in the console instead of breaking a list. A write that changes several documents is one batched write, or a transaction when it must read first, so it is all or nothing. It also decides what this device keeps between visits, and checks it again when it reads it (State, below).
- **`ai/` is the only layer that imports `firebase/ai`.** It is reached through an `AiClient` interface, so tests and end-to-end runs use a deterministic fake.
- **`platform/` wraps browser APIs** that are not Firebase: speech synthesis, voice input (`createVoiceInput`, §8), the connection state (`createConnection`, §7), values kept in IndexedDB (`createDeviceStore`, which never fails: without storage it just keeps nothing, and says so with `works`), a script of the page that has to load in the end (`insistOnScript`, §7), whether a screen's code failed to load (`watchCode`, Loading below), the kind of device for the review log (`deviceKind`: a coarse pointer, such as a touch screen, counts as mobile), the key that starts a command shortcut as the keyboard prints it (`commandKey`: ⌘ or Ctrl), whether the browser runs on Android (`isAndroid`) and whether the installed app was opened with no referrer (`isDirectAppLaunch`), both for the share target (§6), and device preferences in local storage (`createDevicePrefs`, such as the voice for each accent). Features use it so they stay testable with fakes. `app/` creates one `createConnection()`, one `createDevicePrefs()` and one `createVoiceInput()` and shares them through context; two preference instances in one tab do not see each other's writes.
- **`engine/`** stands beside `src/`: the speech engine, built, with what it takes to build it again ([engine/README.md](../engine/README.md)). Only `platform/` imports from it. It is under the GPL, unlike the rest ([ADR 0021](decisions/0021-voice-input-on-the-device.md)).
- **`ui/` knows nothing about the product.** It holds components built on Kobalte primitives and styled with tokens ([ADR 0010](decisions/0010-css-tokens-kobalte.md)).
- **`features/`** compose everything. A feature imports another feature only through its `index.ts`, never its files, and so does `app/`. Shared pieces that know the product live in small features of their own: `context` (the signed-in app's services, `useApp()`), `common` (shared messages, the states of a screen that waits or failed, and saving a capture), `voice` (the text field one can speak into, and the download it needs), `practice` (the session runner, and the order of its cards, which Today counts) `library-session` (the Library's lists, filters and words, which the signed-in app holds while the Library screens stay a lazy route) and `item-row` (an item as a row: its kind, what its card says and how its draft goes, which Today, the Inbox and the Library show). A screen that imports from a feature loads everything that feature's `index.ts` names, so what several screens share must not sit in one screen's feature.
- **`app/`** is the shell: the router, the frame (header, tab bar, side rail, sidebar), the sign-in gate, the update and connection banners, and the services every screen shares. It creates them once per signed-in account and provides them with `AppContext`.

`app/` may import every layer (a feature through its `index.ts`). The rules are enforced in CI by `scripts/check-layers.mjs` (`pnpm check:layers`), which also keeps `domain/` pure: no `Date.now()`, argument-less `new Date()`, `Math.random()` or browser globals. It is a script because the allowed imports depend on the importing file's layer, which Biome's import restrictions cannot express without one override per layer.

### Routes

| Path | Screen |
|---|---|
| `/` | Today: topic filter, due and new counts, Start practice, quick capture, the first Inbox items |
| `/capture` | Share-target landing (GET `?title&text&url`): saves at once on Android when the installed app was opened with no referrer, as a share opens it; otherwise after **Save** (§6). Confirms with Undo |
| `/inbox`, `/inbox/:id` | Inbox list and processing (draft review, AI chat, related items, level, a question's topics) |
| `/practice` | Session runner and summary (`?topic=` filter) |
| `/library`, `/library/:id` | Search and filters (kept in the address), item detail: level, a question's topics, archive |
| `/settings` | Languages, About me, new cards at once, retention, accent and voices, theme, topics (add, rename, delete), export, sign out |

Sign-in is not a route but a gate in front of every route: signed out, any address shows the sign-in screen, and an account that is not allowed shows a clear message. After sign-in the learner stays on the address they opened.

**Loading.** The first paint needs no Firebase: the entry chunk holds the router, the frame and the loading state. The gate, which loads Firebase, and every screen are separate chunks loaded on demand, so the first route stays within its budget (§9). Signed-out learners load the gate too, so it holds only what the signed-in frame needs on every screen; a screen stays out of it even when the frame holds that screen's state (as `LibraryProvider` comes from `library-session`, not from the Library screens). The code of a screen can fail to load: without a connection on a first visit, or when a tab still runs a version that is no longer deployed. Vite reports that with `vite:preloadError`, which `watchCode` listens to, so the screen can offer **Reload** instead of a try that cannot work (screens.md §1).

**Theme.** The chosen theme is stored in Settings and mirrored to local storage (`orbit.theme`). A short script in `index.html` reads the mirror before the first paint, so a dark theme never flashes light. The Content Security Policy allows that script by its hash (§6).

### State

- **Server state:** Firestore listeners exposed as Solid signals. They keep the phone and the laptop in step. The lists every screen needs (settings, topics, the Inbox, due and new cards) open once after sign-in and stay open, so moving between screens reads nothing again. The Library's lists open on its first visit and then stay open the same way (`LibraryProvider`).
- **What the device keeps** ([ADR 0020](decisions/0020-keep-what-the-learner-waits-for.md)), in the IndexedDB database `orbit`, under the account's uid. Signing out, or signing in with another account, removes all of it but the outbox, whose changes are nowhere else yet: they wait for their account, unless the learner gives them up when signing out (screens.md §9).
  - *Copies* (`data/copies.ts`): settings, topics, the Inbox, due and new cards, and the Library's first page, as the server sent them last. Each of these lists starts with its copy and goes on with the server's. A copy of the due cards is out of date once its horizon has passed; it then shows only after 3 s without an answer. `synced` in the app's context says whether every shared list has come from the server in this visit. A copy may be old, so what writes from a list waits for that, and so does what says that something is not there: Settings, the draft worker, an empty Inbox, an item that is missing.
  - *The outbox* (`data/outbox.ts`): what the learner did and the server has not confirmed, as plain data (`data/actions.ts`): capture, approve, discard, grade, the related words of an approval, and the Undo of a capture or a discard. `app/saves.ts` sends them and puts them on top of the shared lists, so an approved item is out of the Inbox at once and a graded card has its new schedule. Actions on the same item or card go one after another, the others side by side. One that is not saved is sent again after 1, 2, 5, 15 and then every 30 s, as soon as the app knows that the connection is back, and by the next visit. A try ends without an answer after 30 s: Firestore never answers a transaction whose request for a new sign-in token was lost with the connection, so the outbox also asks Auth for a valid token first. Only a `RefusedError` ends an action, and the learner hears of it: the item was handled or the card practised on another device, the draft has changed, what the action changes is gone or damaged, the server calls the write invalid, or the rules refuse it. The rules also refuse everything while App Check has no valid token, so their refusal counts only when they let the account in right after and then refuse the action again (`sendAction`). Any other failure is tried again, and when an action still waits after 15 s, a notice says so (screens.md §2). The server may have stored an action although its answer was lost, so each is safe to send twice: ids are made on the device, and each is a transaction that finds what the first try stored.
  - *Items for practice* (`data/practice-items.ts`), §3, read budget.
  - *The account* is in local storage (`orbit:v1:account`), which can be read before the first frame. The app opens for it while Auth restores the session and the allowlist is checked; a session that ended, or an account that is not on the list, then replaces it. A check that fails or is refused changes nothing for this account, as that is also the answer while App Check has no valid token.
- **Time:** one clock signal ticks each minute and when the tab becomes visible, so due counts follow the time of day without a reload.
- **UI state:** local signals. Session-runner state lives in signals inside its route; the address carries only the filter (`?topic=`). An open edit of a Library card lives in the Library session (`LibraryProvider`), so it stays open while the learner is on other screens, until it is saved or cancelled; sign-out ends it.
- No global client store: Firestore and the URL are the shared state.

## 5. AI

- **Client:** `firebase/ai` with the Gemini Developer API backend, on the Firebase app that `data/` starts, with limited-use App Check tokens. The AI service reads App Check once, when it is created, so `ai/gemini.ts` creates it on the first request, after `data/` has started App Check. The model id lives in one constant, `AI_MODEL` in `ai/gemini.ts`: the current Flash-Lite-class model (`gemini-3.5-flash-lite`), chosen for cost and speed. A request that has not answered after 60 s is given up. Orbit counts them itself, from the request for an App Check token on: the SDK's own limit starts after that, and a token may never come (§7).
- **Structured output:** every call sets `responseMimeType: application/json` and a `responseJsonSchema` (`ai/json-schemas.ts`, plain JSON Schema keywords only). The response is then validated again with Valibot in `domain/`. Invalid output counts as a failed attempt.
- **Versioned prompts:** prompts live in `ai/prompts.ts` with a `PROMPT_VERSION`. Every proposal stores `model` and `promptVersion`. Text from the learner or a shared page is quoted as data, never as instructions.
- **One interface:** features depend on `AiClient` (`ai/client.ts`) only. Tests and end-to-end runs use the deterministic fake in `ai/fake.ts` (`VITE_AI=fake`).
- **Errors:** every failure is an `AiError` with a reason the UI can explain: `quota` (HTTP 429), `network` (the request never reached Google), `unavailable` (5xx, or no answer after 60 s), `blocked` (safety filters, or a language the model does not support), `invalid-output`, or `failed` (including App Check failures). A request the app cancels stays an `AbortError` and shows nothing.
- **Right after the first deploy:** send one real `draft` with no kind, three translation languages and a few topics on the list ([deploy.md step 9](deploy.md#9-check-the-ai-once)). It uses the largest response schema, and Gemini may reject a schema it finds too complex. The topics are an `enum` in it, one reason for the limit of 20.

**Operations:**

| Operation | Input | Output |
|---|---|---|
| `draft` | text, context, kind hint, translation languages, About me, and the learner's topics unless the kind is a word or grammar | `kind` plus that kind's proposal, a suggested level and, for a question, topics from the list |
| `refine` | current proposal plus the learner's request | A complete revised proposal (never a patch, so validation stays simple). The UI highlights what changed |
| `ask` | current proposal plus a question | A free-text answer. The learner can add it to the card's notes |
| `checkSentence` | target term, sense, the learner's sentence | `{ verdict: correct \| minor \| wrong, corrected?, explanation }` |

**The draft worker (client-side queue):**

- It runs in the open app and finds its work in the Inbox listener: new captures, and items left `pending`, `generating` with an expired lease, or `failed` with a retry due.
- It claims an item by moving it from `pending` (or `generating` with an expired lease, or `failed` once its `retryAt` has passed) to `generating`, with `leaseUntil = now + 90 s`, inside a Firestore transaction. Two devices therefore never draft the same item. Before the transaction it waits until this device's own writes have reached the server (`waitForPendingWrites`): the listener shows a new capture before it is saved, and a transaction reads the server.
- It processes at most two items at a time.
- A draft gets at most 3 automatic attempts: the second 30 s after the first failure, the third 5 min after the second. A claim whose lease ran out counts as an attempt. Retry starts again from zero.
- Before it stores a result, the worker checks inside a transaction that it still holds the claim (`claimId`). A device that took longer than its lease therefore never overwrites the work of a device that took over.
- The rules are pure functions in `domain/draft.ts`; `data/` applies them inside the transaction. The worker itself is `ai/worker.ts`: it is fed the Inbox listener's items, starts nothing while offline, cancels the draft of an item that leaves the Inbox, and sets one timer for the next retry or lease end. It drafts the item as the claim transaction read it, so a local copy that is behind never decides the text. It cancels a running draft whose result would be thrown away: the item left the Inbox, or a snapshot shows a newer draft than its claim (a higher `revision` after an edit, or more `attempts` after another device took over); a snapshot from before the claim never cancels it. After a refused claim, a finished attempt or a storage error, it leaves the item alone until a snapshot shows its stored state changed, or for 2 s, then 10 s, 1 min and 5 min while it stays the same: a refused claim usually means another device changed the item and the listener has not shown it yet. No timer is longer than an hour.

**Failures:** a failed AI action shows a short reason and a Retry button. A draft that fails 3 times stays `failed` in the Inbox, with Retry.

**Privacy:** item text, context, *About me*, the learner's requests and questions to the AI and practice sentences are sent to Google's Gemini API. On the free tier, Google uses this data to improve its products, and human reviewers may read it ([Gemini API Additional Terms of Service](https://aistudio.google.com/docs/terms), "Unpaid Services"). This is stated in the README and in Settings. What the learner says is not sent anywhere: the device turns it into text itself (§8).

## 6. Security

**Threat model:** one owner and the public internet. The assets are the owner's data and the project's AI quota.

| Control | Detail |
|---|---|
| Authentication | Google sign-in only, in a popup. When the browser blocks the popup, sign-in switches to a full-page redirect. `authDomain` is the Hosting domain (Firebase's "redirect best practices", option 1), so the Google OAuth client ("Web client (auto created by Google Service)" in Google Cloud > APIs & Services > Credentials) must list `https://<hosting-domain>/__/auth/handler` among its authorized redirect URIs |
| Authorization | Rules allow `users/{uid}/**` only when `request.auth.uid == uid` and `access/{uid}` exists ([ADR 0009](decisions/0009-allowlist-access.md)) |
| Data validation in rules | Exact keys, types, enum values and size limits for every document (`firestore.rules`, tested in `tests/emulator/rules/`). A card's id must be `{itemId}-{template}`. Content is checked as a map; its fields are validated by the client. `reviews` are create-only, cards are never deleted, and only Inbox items that were never approved can be deleted. An approved item keeps its approval time, kind and content (a map, archived too), and never returns to the Inbox. The data layer checks the same limits before it writes, so the learner sees a clear message instead of a refused write |
| App Check | reCAPTCHA Enterprise, enforced for Firestore and AI Logic. AI Logic calls use limited-use tokens (replay protection). A debug token is read only in development builds and belongs in `.env.development.local`: `vite build` also loads `.env.local`, and a token in the deployed app would let any browser pass App Check |
| Quota abuse | AI Logic per-user rate limit lowered from the default 100 to 20 requests/min. No billing account, so the worst case is a used-up free tier, never a bill. That worst case includes App Check's reCAPTCHA assessments (below), which can stop the owner's own Firestore access until the next month |
| Content Security Policy | Enforced on every path: `frame-ancestors`, `base-uri`, `object-src` (`firebase.json`). The full policy is sent as `Content-Security-Policy-Report-Only` on every path but `/__/**` until it has been checked in a browser on a real deployment ([deploy.md step 10](deploy.md#10-check-the-headers-and-the-content-security-policy)): scripts from the app, its WebAssembly (`'wasm-unsafe-eval'`, for the speech engine), the theme script in `index.html` by its sha256 hash, Google's sign-in loader (`apis.google.com`) and reCAPTCHA; connections only to the Auth, Firestore, App Check and AI Logic APIs, reCAPTCHA, and where the speech models come from (`huggingface.co`, which sends each download on to its file servers under `hf.co`, and `raw.githubusercontent.com`); frames only from the app's own site (`/__/auth/iframe`, as `authDomain` is the Hosting domain, so the app must be opened there) and reCAPTCHA; images from the app, plus the one Firestore loads to test the connection after a network error. Firebase's own sign-in pages under `/__/auth/` run an inline script (nonce `firebase-auth-helper`) and call `www.googleapis.com`, so the full policy stays off `/__/`. Inline styles are allowed because reCAPTCHA's widget is reported to need them; Orbit's own code sets styles only through the DOM, which the policy does not limit. A unit test (`app/hosting.test.ts`) fails when the theme script changes without its hash, when voice input could not start its engine or reach its models, or when a policy that limits scripts or connections reaches `/__/` |
| Deploys | `firebase deploy` builds the app afresh before every Hosting deploy (`predeploy` in `firebase.json`) and refuses a build with an empty required value, the emulators, the fake AI, an App Check debug token, or a project id other than the deploy's (`GCLOUD_PROJECT`, which firebase-tools sets for predeploy commands) (`deployProblems` in `data/config.ts`, the same list `readConfig` uses; `scripts/check-deploy.mjs`). Builds without a config, as in CI, still work and show "Orbit is not set up yet." |
| API key | The Firebase web config is public by design. The key is restricted in Google Cloud to the Hosting domains and the Firebase APIs used |
| Secrets | None in the repository. Per-deployment config comes from `.env.local` (`.env.example` is committed) |
| Share target | `/capture?title&text&url` is a plain GET address, so any website can link to it. It saves at once only on Android (`isAndroid` in `platform/`), when the page runs as the installed app (`display-mode` is `standalone` or `minimal-ui`) and `document.referrer` is empty, as when a share opens it (`isDirectAppLaunch`). On every other platform, and otherwise on Android, it shows what was shared and waits for **Save** (screens.md §5) |

**Share target, what is left:** nothing proves that a share opened the page. The [Web Share Target](https://wicg.github.io/web-share-target/) spec opens a new top-level browsing context on the GET address ("Launching the web share target", steps 7, 10 and 12) and says nothing of a referrer, a display mode or a user gesture. It advises POST when the target "performs a side-effect without any user interaction"; but Hosting runs no code on the Spark plan, and a form on any site can POST too. The checks, and what each is worth:

- **Platform** carries the check, with the display mode. On a laptop, Chrome 139 and later open a link to an installed app's address in the app by default, on Windows, macOS and Linux ([Chrome: PWA navigation management](https://developer.chrome.com/docs/capabilities/pwa-navigation-management)). A link on any website, with `rel="noreferrer"`, then runs as the installed app with no referrer, as a share does. So a share saves at once only on Android: `navigator.userAgentData.platform` is `Android` (the values are those of [Sec-CH-UA-Platform](https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/Sec-CH-UA-Platform)), or, in a browser without it or with an empty platform, the user agent string names Android. Every other platform asks first. On Android the page must also run as the installed app, which a share opens: `display-mode` is `standalone` or `minimal-ui` ([Manifest, display modes](https://www.w3.org/TR/appmanifest/#display-modes)). `fullscreen` is not trusted, because a browser tab that the learner made full screen matches it.
- **Referrer** only adds to it. `document.referrer` is the empty string when there is no referrer ([HTML](https://html.spec.whatwg.org/multipage/dom.html#dom-document-referrer)), and any site can send none (`rel="noreferrer"`, `Referrer-Policy: no-referrer`; [Referrer Policy](https://www.w3.org/TR/referrer-policy/)). It catches a link that does tell its page, also in the installed app. A sign-in by full-page redirect can bring the page back with the sign-in page as its referrer; that share then asks first too.
- **Unverified:** a real Android share may come with a referrer. Chrome takes an `android-app://` referrer from the app that opens a page (`IntentHandler.getReferrerUrl` in Chromium), and a sharing app may send its own. Every share from such an app then asks first: safe, but one tap more. Whether the installed app gets it from a share has not been checked on a device; it is on deploy.md's list of checks on a real device ([step 11](deploy.md#11-check-once-on-a-real-device)).
- **Not usable:** `Sec-Fetch-Site` would tell a website's link (`cross-site`) from a share, but the page cannot read request headers, and the service worker gets the request before the browser adds them ([Fetch](https://fetch.spec.whatwg.org/), HTTP fetch and HTTP-network-or-cache fetch). The Navigation API's `navigation.activation` tells how the page was reached (push, replace, reload), not what started it.

So one way remains on Android: a link to Orbit's address tapped in another Android app, such as a chat or a mail app, opens the installed app, whose intent filter covers its scope ([WebAPKs](https://web.dev/articles/webapks)). When no referrer comes with it, it saves at once. Each such link needs the learner's tap, adds one item, which the page then shows with **Undo**, and starts one AI draft, within the per-user rate limit.

**Known gap:** AI Logic does not check the allowlist. Someone who signs in on the deployed origin and passes App Check can spend the AI free tier up to the rate limit, but cannot read or write any data. A Cloud Functions proxy would close this, but it needs the Blaze plan; rejected for v1 in [ADR 0005](decisions/0005-gemini-via-firebase-ai-logic.md).

The same person can also use up App Check's reCAPTCHA assessments. Without billing, reCAPTCHA allows 10,000 a calendar month for the whole organization, then answers HTTP 429 until the 1st ([reCAPTCHA billing](https://cloud.google.com/recaptcha/docs/billing-information)). App Check uses one assessment per new token ([App Check with reCAPTCHA Enterprise](https://firebase.google.com/docs/app-check/web/recaptcha-enterprise-provider)). Replay protection takes a new limited-use token, so one assessment, for every AI request ([AI Logic and App Check](https://firebase.google.com/docs/ai-logic/app-check)); each open app also refreshes its token halfway through its time to live, which is every three and a half days with the 7 days of [deploy.md](deploy.md#register-the-web-app-with-app-check). At 20 AI requests a minute, one account uses up 10,000 assessments in about 8 hours; several accounts do it faster, and Google does not document how AI Logic counts a "user". App Check then most likely cannot issue tokens, and enforced Firestore refuses the owner as well, until the 1st; Google's documentation does not state this, so it is likely, not certain. Recovery: unenforce App Check for Firestore until the 1st, while the rules and the allowlist keep protecting the data, then enforce it again ([deploy.md](deploy.md#app-check-runs-out-of-assessments)). Replay protection stays on, as Firebase recommends.

## 7. Connectivity and sync

- **A connection is assumed** ([ADR 0008](decisions/0008-online-only.md)), and a lost one stops only what needs the server ([ADR 0020](decisions/0020-keep-what-the-learner-waits-for.md)).
- **Firestore:** the default memory cache, with no persistence. Realtime listeners keep the phone and the laptop in step. What the device keeps between visits is Orbit's own (§4, State).
- **Is there a connection?** The browser's `online` and `offline` events only say whether the device has a network: they miss a Wi-Fi without internet, and some VPNs report none while the network works. So the server's word comes first (`platform/connectivity.ts`). A listener on the user document asks for metadata, which says whether Firestore has the server's current state (`firestoreServer` in `data/connection.ts`); the settings listener follows the same document, so this reads nothing more. The connection is gone at once when the browser says so too, after 2 s when only the server is out of reach, and after 10 s when it never answered. A server that refuses the listener counts as out of reach: it refuses the lists too, so what shows may be old, and nothing can be saved. When the app comes back to the front without one, it connects again at once, not after Firestore's own pause, which can be a minute. When the device has a network but the server is out of reach for 30 s, the notice also offers **Reload**, as something this visit started with may be in the way (`stuck`).
- **Losing the connection:** a quiet notice says so, with the number of changes that wait. Capture, Approve, Discard and practice go on, and are saved later (§4, the outbox). An edit, Draft again, Split, changes in the Library and in Settings, Paste many, the export and the AI are disabled until the connection returns, so no such write waits in memory and is lost when the tab closes.
- **A start without a connection:** App Check adds Google's reCAPTCHA script to the page once, and does nothing when it does not load: every request that needs a new token would then wait until the page is loaded again. So Orbit asks for that script again when the browser finds a network, and after 5 s, 30 s and then every 2 minutes (`data/app-check.ts`).
- **A sign-in that hangs:** before the popup opens, Firebase Auth loads Google's script (`apis.google.com/js/api.js`) with no time limit, so a script that never arrives would keep sign-in waiting for ever. On a laptop the script loads on the first press of **Continue with Google**; on phones and in Safari it loads with the page, but not on a device that remembers its account, which starts faster without it (`data/firebase.ts`). The sign-in screen stops waiting after 15 s with the page in front, and the wait pauses while the popup has the focus or the page is hidden (screens.md §3).
- **Practice without a connection** goes on with the cards whose items this device keeps, in the same order as always, and says so when none is left. It opens the same way when the server takes longer than 3 s. Once the server answers, the cards in the queue are checked against it: one that was practised or changed elsewhere is replaced or left out (`check` in `features/practice/deck.ts`). When the connection returns, the session goes on by itself (screens.md §7).
- **Share target without a connection:** saves like any capture (§4, the outbox). The share leaves the address before it is saved, and its history entry keeps the item id made on arrival, so neither a reload nor Back makes a second item (screens.md §5).
- **Service worker** (vite-plugin-pwa, Workbox): precaches the app files for a fast start and clean updates, with the speech engine and its word list (2.8 MB, 0.9 MB on the way). It caches no data, and no speech models.
- **New versions:** the browser looks for a new service worker only when a page loads, and an installed app on a phone can stay open for days, running old code against newly deployed rules. So an open app also asks for one when it is shown again, and every hour while it is in front and online (`registration.update()`, `app/update.ts`). A new version waits until the learner presses **Reload** in the banner, which practice never shows (screens.md §2); nothing reloads by itself. A page that no worker controls (the first visit, or a hard reload) is not told when the new version takes over, so after Reload it waits for the new worker to be active, or to be replaced by a newer deploy, and then reloads. Whether a worker controls the page is read once, when it loads, as workbox-window does.
- **Two devices change the same item:** a change to an existing item is a transaction that reads the stored item and decides from it, never from the copy on screen, which may be old. Inbox changes (edit, kind, Draft again, discard, split, approve) fail with `NotInInboxError` once another device approved, discarded or deleted it (Undo of a capture), so the screen, or a toast when the learner has moved on, can say that the item was handled there; restoring follows the stored approval, and only an approved item's topics can be set.
- **Two devices grade the same card:** a grade is a transaction (`recordReview`) that reads the stored card and writes its new schedule and the review together. When the stored `fsrs.reps` or `fsrs.lastReviewAt` is not the one the session read, another device reviewed the card since: nothing is written, `ReviewedElsewhereError` is told in a toast, and the session takes the grade back and leaves the card out (learning-model.md §6). A session without a connection can end this way for many cards at once, which one toast counts. Every review adds 1 to `reps`; `lastReviewAt` alone would miss a review from a device whose clock is behind, which the scheduler records at the time of the last review. When the review id is already stored, an earlier try landed and only its answer was lost: nothing is written again, and the stored rating and schedule are returned, whichever button was pressed this time, also when the card was deleted since. Otherwise a card that is gone or damaged fails with `CardUnavailableError`, and the grade is taken back too.
- **A grade sent as the connection drops:** a transaction fails without a connection, so the outbox sends it again, with the same review id: a write that did land is not stored twice. A card that comes back in the session is graded on the schedule worked out on the device, and its grades are sent in order, so each finds the card as the one before left it.
- **A card edited in the Library:** the open edit keeps the card it started from. An edit left as it was writes nothing, so it never puts back a card another device changed. An edited card replaces the stored content, whatever another device wrote since the fields opened (last write wins). `updateContent` returns the content it replaced, read in its transaction; when that is not the card the edit started from, the toast says the save replaced a change from another device, and **Undo** puts back exactly that change.
- **Other conflicts:** last write wins per document.
- **Clock:** due dates use the device clock. Small skew is harmless for intervals measured in days.

## 8. Platform features

| Feature | API | Fallback |
|---|---|---|
| Share from any app (Android) | Web Share Target, GET, in the manifest | Quick add |
| Pronunciation | `speechSynthesis`, one voice per accent (`en-US`, `en-GB`) | A missing accent's play button is hidden; Settings explains how to add a voice |
| Voice input | `getUserMedia`, an audio worklet and WebAssembly with SIMD, in a worker (below) | No microphone button, and no group in Settings, in a browser without one of them: older than Chrome 116, Firefox 124 or Safari 17.4 |
| Desktop shortcuts | ⌘/Ctrl-K capture, Space reveal, `1`/`2` grade, Esc close | |
| Install | Web app manifest, maskable icons | Works in a browser tab |

### Voice input

The learner speaks into a text field, and the device writes it down itself, with TinyASR ([ADR 0021](decisions/0021-voice-input-on-the-device.md)). What a field shows meanwhile is in [screens.md §1](screens.md#1-rules-for-every-screen).

- **The way of a sound** (`platform/speech-input/`): `microphone.ts` opens the microphone, as it is, without what browsers do for calls. An audio worklet hands over 43 ms at a time, `resample.ts` turns it into 16 kHz, and `listen.ts` sends it to a worker (`hearing.worker.ts`). The engine there answers with all the words so far, whose end can still change, and with how long it has been quiet. The microphone closes when the learner stops, before the last words are worked out. The code for the downloads, which also finds out what the device has, is loaded beside the app; the code for the microphone when it is first needed, as most visits go without.
- **Models** (`models.ts`, `files.ts`): one or more speech models of 30 to 39 MB, and a voice detector of 2 MB, which tells speech from silence. They are downloaded only when the learner asks for it, from a fixed version at Hugging Face, or at GitHub when that fails. A file whose SHA-256 is not the expected one is not used. They are kept unpacked in Cache Storage (`orbit-voice`), where voice input finds them without a connection too. They hold nothing about the learner, so signing out leaves them. The browser may remove them when the device is full. Safari also does it for a page in a tab [after 7 days of use without a tap, a click or a key press on it](https://webkit.org/tracking-prevention/), not for an installed app. The microphone then offers the download again.
- **Which models, and how they listen** is a rule in `domain/voice.ts`: as few models as hear English and the learner's translation languages. For each field, one *ear* (a model in one of its modes) that hears all the languages spoken there, if there is one. Uzbek, Russian and English are one model, and one ear that writes each in its own letters, also in one sentence. The ear for English alone has a *fallback*, that mode for all three, for speech it writes nothing for: a strong accent, or another language. Where it takes several ears, each hears the whole of it once the learner stops, and the words that are likeliest as speech are written; until then no words show.
- **What is written** is in `domain/voice.ts` too: the spelling Orbit uses (the model writes Uzbek "ş" and "ç" where Orbit writes "sh" and "ch"), a word or a phrase without a capital and a full stop, and the spaces and the capital that belong where the caret is (Chinese and Japanese have neither). "Musiqa." and "Xöp." as sentences of their own are left out: the Uzbek model writes them for a cough, a laugh or a bang.
- **English words:** the engine leans on a list of 119,000 English words. One that is not on it is written only when it is clearly said.
- **Memory:** the worker holds 100 to 150 MB for one model while the learner speaks and for three minutes after, then it ends. Three models took 193 MB.

## 9. Quality bar

| Area | Standard |
|---|---|
| Types | TypeScript `strict`, plus `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes` and `verbatimModuleSyntax`. `any` only with a comment that says why |
| Lint and format | Biome. CI fails on warnings |
| Unit tests | Vitest. `domain/`: 100% branches. `data/` and `ai/` tested against the Firebase Emulator Suite and the fake AI client |
| Component tests | Vitest with jsdom, for `ui/` behaviour (focus, keyboard, ARIA). Components render through `@solidjs/web` and are queried with `@testing-library/dom`, because `@solidjs/testing-library` targets Solid 1 |
| Solid findings | Every unit and component test fails when Solid's dev build finds a read that cannot update (`STRICT_READ_UNTRACKED`), or an effect that feeds a value back into its own inputs or passes it on one update late (`EFFECT_WRITES_OWN_SOURCE`, `EFFECT_RELAY_TEAR`). A value that follows another is worked out in the same update (a memo, a writable memo, a store), not set from an effect. The only findings allowed come from inside Kobalte; `src/test/strict-reads.ts` names each one and says why it is harmless |
| End-to-end | Playwright on desktop Chromium and a mobile Chromium profile, against emulators and the fake AI. Covers capture → approve → practise, voice input (a recording in three languages, as the microphone hears it, and the real speech model), the share target, settings and the no-connection banner |
| Accessibility | axe checks in end-to-end tests on every route; WCAG 2.2 AA |
| Performance | First route ≤ 150 KB of JS gzipped. LCP < 2.5 s and INP < 200 ms on a mid-range Android phone. Budgets checked in CI. `package.json` marks only CSS as having side effects, so importing one component from an index such as `~/ui` does not pull the rest of the index into the entry chunk. In return, no source module may be imported only for its side effects (`pnpm check:layers`). Firebase, valibot and ts-fsrs must not be in the first route. The build leaves out `re2js`, 45 KB that Firestore needs only for pipeline queries (`src/data/no-patterns.ts`). The sign-in gate adds ≤ 220 KB on top of the first route and holds no screen that the routes load lazily, other than capture, whose sheet opens from every screen. A screen holds no other screen's code, so opening one never waits for two: what two screens share is a small feature of its own. The one exception is Today, which counts the deck with practice's code and starts it (`pnpm check:budget`) |
| CI | GitHub Actions on every pull request: typecheck, lint, unit, build, end-to-end. `main` is protected; squash merge only |

## 10. Repository layout

```text
.
├── PRODUCT.md            product truth (what and why)
├── DESIGN.md             visual system: tokens, components, motion
├── docs/
│   ├── architecture.md   this file (how)
│   ├── learning-model.md teaching rules and research
│   └── decisions/        ADRs (why, one decision each)
├── src/
│   ├── app/  features/  ui/  styles/
│   ├── domain/  data/  ai/  platform/
├── engine/               the speech engine: TinyASR, our changes to it, the built files (GPL)
├── tests/e2e/  tests/emulator/
├── scripts/              layer check, bundle budget, deploy check, icon generator
├── firebase.json  firestore.rules  firestore.indexes.json
└── .github/
```
