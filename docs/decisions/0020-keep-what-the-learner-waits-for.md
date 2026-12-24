# 0020. Keep on the device what the learner waits for

- Status: Accepted
- Date: 2026-12-24

## Context

The owner found Orbit very slow, and asked for better handling of a lost connection.

With a round trip of 200 ms to the server, the learner waited at every step:

| | Laptop |
|---|---|
| Open the app, until Today shows its numbers | 2.2 s (3.1 to 3.7 s on a phone with a processor four times slower) |
| Approve a card | 1.4 s |
| Grade a card, until the next one shows | 0.7 to 1.3 s |
| Save a capture | 0.4 to 1.3 s |

Almost all of it was waiting for Firebase, not work. A start is a chain of requests, each of which waits for the one before: Auth checks the account, Firestore opens its connection and sends the token, and then the lists are read. An approval or a grade is a transaction, which reads before it writes. So the time depends on the distance to the server, not on the size of the app or of the data.

[ADR 0008](0008-online-only.md) accepted this. Nothing is kept on the device, and nothing is saved without a connection, because the owner learns where there is internet and offline support costs a lot. Both reasons still hold. But the two things that hide the distance, showing what is already known and saving in the background, are also what a connection that drops for a while needs.

## Decision

The server stays the source of truth, and every list follows it. The device keeps only what the learner would otherwise wait for, for the account that is signed in:

- **Copies to show first** (`data/copies.ts`): the settings, the topics, the Inbox, the due and the new cards, and the first page of the Library, as the server sent them last. A copy is only ever shown. What writes from a list, or says that a list is empty, waits for the server's.
- **The account** (`data/account.ts`): the app opens for the account that was signed in, while Auth checks it. This gives nothing away, as the rules check every read and write.
- **What the learner did, until it is saved** (`data/outbox.ts`, `data/actions.ts`): a capture, an approval, a discard and a grade, each with its Undo. The screen goes on at once. The action stays on the device and is sent again, also by a later visit, until the server has stored it or it can never be stored. A failure that may pass never ends it. It is stored once, however often it is sent.
- **The next cards of practice** (`data/practice-items.ts`): the items of the next 20 cards and of the 20 that come due after them are read ahead, and the last 100 items stay on the device. Practice opens with one of them and checks it against the server. Without a connection it goes on with them.

Everything else still needs a connection and says so: an edit, Draft again, Split, changes in the Library and in Settings, Paste many, the export and the AI.

**Whether there is a connection is for the server to say** (`platform/connectivity.ts`). The browser only knows whether the device has a network, which is also true behind the login page of a hotel's Wi-Fi.

**Signing out removes all of it.** It first waits up to 10 seconds for what is not saved yet, and asks before it drops anything. When the session ends in another way, or another account signs in, only the changes that are not saved stay, until their account is back.

This amends two rules of ADR 0008: nothing is kept between visits, and actions that write are disabled without a connection. It also amends how [ADR 0016](0016-first-grade-wins.md) tells the learner. The first stored grade still wins, but the next card is on the screen by then, so a toast names the card: "“candid” was practised on another device." The summary takes the grade back.

## Alternatives considered

- **Firestore's persistent cache:** it keeps lists and plain writes, but [transactions fail without a connection](https://firebase.google.com/docs/firestore/manage-data/transactions), and an approval and a grade have to be transactions, because another device may have come first. So the screen would still wait for them. A list read from that cache can also be incomplete (architecture.md §3, first values).
- **Load less code, or load it earlier:** worth doing, and done where it was free, but code was never what a start waited for.
- **Wait for each save behind an animation:** it hides 200 ms, not a second, and does nothing without a connection.
- **Offline support for everything:** two devices could then change the same card, settings or topics without knowing, which needs a rule for each field. The reasons of ADR 0008 against it stand.

## Consequences

- On the same connection, Today shows after 0.1 to 0.2 s (0.4 to 0.7 s on the slow phone), and the screen goes on within 0.02 s after a capture, an approval or a grade (0.12 s after the first grade of a session). The first visit on a device has no copies and waits as before.
- The first moment can show something old, until the server's lists arrive. Only what differs is drawn again.
- A save can be refused after the screen went on. A toast says which one, with a way on. This is rare for one learner.
- Two devices that practise the same card without a connection keep the grade that arrives first, even when the other was made earlier.
- What is kept stays on the device until the learner signs out, for anyone who can open their browser, as the signed-in app itself does.
- The browser may delete what a page keeps. For the copies that costs one slower start, but a change that was not sent yet is lost. Safari does it to a page in a tab [after 7 days of use without a tap, a click or a key press on it](https://webkit.org/tracking-prevention/), not to an installed app. The notice therefore counts the changes that wait.
- A new version can find what an older one kept. Copies are checked like documents and dropped when they do not pass. An action that changes its shape needs a new `kind`.
- `src/data/copies.test.ts`, `src/data/outbox.test.ts` and `src/app/saves.test.tsx` guard the rules, `tests/emulator/data/actions.test.ts` guards that each action is stored once, and the end-to-end tests guard what the learner sees without a connection.
