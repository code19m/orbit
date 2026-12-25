# Screens

What each screen shows, how it behaves, and what it says. The rules come from [PRODUCT.md](../PRODUCT.md), [learning-model.md](learning-model.md), [architecture.md](architecture.md) and [DESIGN.md](../DESIGN.md); this file turns them into screens. If a screen and this file disagree, fix one of them in the same pull request.

## 1. Rules for every screen

**States.** Every screen that reads data has four states, and each one is designed:

| State | What the learner sees |
|---|---|
| Loading | What this device last saw, at once; without that, skeleton bars in the shape of the content. No spinner, no blank page. |
| Empty | An icon of what the screen is about, a short title, one sentence and at most one action (DESIGN.md, empty state). |
| Error | What could not be shown ("Could not load the Library.") and one way on: **Try again**, or **Reload** when a part of the app did not arrive. "Check your connection." only when the server was not reached. Never a raw error code. |
| No connection | The notice (§2), and everything this device keeps ([ADR 0020](decisions/0020-keep-what-the-learner-waits-for.md)). In place of what only the server has: "This needs a connection." and "It opens when you are back online." An action that needs the server or the AI is disabled and says so, such as "Editing needs a connection." A screen that could not load tries again by itself once the connection is back. |

**Writes.** What the learner does most never waits: after a capture, an approval, a discard or a grade the screen goes on at once. The change is saved in the background, also when the connection was gone or the app was closed meanwhile (architecture.md §4, State). Every other change waits for the server, and its control is busy meanwhile. A write that can be undone shows a toast with **Undo** (capture, discard, archive, an edit of a card in the Library). A write that fails says so in a toast. One from the background names what was not saved, "Could not save “serendipity”.", with **Try again** where that can help (§11).

**AI.** While the AI works, the place where its answer will appear shows a shimmer line that says what is happening ("Writing the card"). A failed AI action shows its reason (§11) and **Try again**.

**Help.** The resting screen shows values, labels and controls, not explanations. What a label means waits behind the info button beside it, a hint (DESIGN.md, Hint): the texts below that a hint says are marked "Hint". Messages about what the learner must do next stay on the screen.

**Voice.** Every text field has a microphone in its trailing slot, except the two for IPA, which nobody can speak. The device itself writes down what it hears ([ADR 0021](decisions/0021-voice-input-on-the-device.md)); nothing is saved or graded until the learner confirms.

- **The first time**, the microphone opens a line under the field: "Voice input", its size ("36 MB") and **Download**, which become "33%" and **Cancel**. When it is done, a toast says "Voice input is ready.", the line goes, and focus moves to the microphone if it was in the line. Another tap on the microphone closes the line; the download goes on. The size depends on the learner's languages.
- **Listening:** the button turns red and shows **Stop**, with a ring that grows with the voice. A line under the field says "Listening" and names the languages Orbit hears there: English and the translation languages, or the one language of the field, such as English for a card's term. The words come into the field at the caret as they are spoken, each in the language it is said in, also when languages mix in one sentence. The last few can still change. With some translation languages (Spanish beside Uzbek, for example) no single model hears them all. Then the words come at the end, when Orbit knows which language it was.
- **It ends** with **Stop**, with Enter in the field, or by itself: after a silence of 1.5 s where a word or a phrase goes, 2.5 s in Capture, 5 s in a longer text, after a silence of 8 s when no word was said yet, and after 5 minutes, or 1 minute where the words come at the end. The microphone closes at once. When the last words take longer than a moment, a shimmer line says "Writing down what you said"; Enter then saves what the field shows.
- **Escape** takes back what was said, and does nothing else. Typing ends the listening and keeps the words. So does leaving the app: a phone closes the microphone then. A field that is being saved or checked stops at once and stays as it is.
- **One field listens at a time.** Another microphone ends the first one, whose last words still come. Escape and Enter belong to the field that was asked last.
- **How it is written:** a word or a phrase has no capital and no full stop, a sentence keeps both, and in Paste many each sentence gets its own line. "Mr. Smith", and "John F. Kennedy" inside a sentence, stay on one line there, and words said over a selected part of a line stay in that line. Uzbek is written with sh, ch, oʻ and gʻ.
- **Focus** stays in the field, or on the button, and returns to the field afterwards, with the caret behind the words; on a phone only when the learner was typing, so that the keyboard does not open. It never comes back from where the learner went meanwhile.
- The microphone is hidden in browsers that cannot do this (architecture.md §8), and in a field for a language that is no longer in Settings, such as an old translation of a card.

**Focus and keyboard.** Every action works from the keyboard. Focus is always visible. After moving to another screen, focus is on its content. Opening a sheet moves focus into it; closing returns it. Shortcuts never fire while typing in a field, except Escape and ⌘/Ctrl+Enter.

**Copy.** Plain English that a non-native reader understands on the first read: short sentences, no exclamation marks, no emoji, no guilt, no "you missed".

## 2. Shell

The same four destinations at every size: **Today**, **Inbox** (with a badge: the count of items ready to check), **Library** and **Settings**, and **Capture** next to them. Where they stand depends on the width (DESIGN.md, Layout):

- **Phone (below 40 rem):** a navy header (56 px) with the screen title and a **Capture** icon button; content; a navy tab bar (72 px) with the destinations.
- **Tablet (from 40 rem):** a navy rail (88 px) on the left with the logo, **Capture**, the destinations as icons over short labels, and the account's initial at the bottom. The screen title stands above the content.
- **Laptop (from 80 rem):** the rail becomes a sidebar (240 px), with the app name, **Capture** and its key (⌘K or Ctrl K), names beside the icons, and the account's name and email.

A detail screen has a **Back** arrow before its title, which leads to its list. Content is at most 80 rem wide and centred.

**Practice** hides the header, the tab bar, the rail and the sidebar: it is a focus screen with the route line on top and a **Stop** button.

**Banners** sit above the content, below the header:

- **Update ready:** "A new version of Orbit is ready." **Reload**. Shown when the service worker has a new version; never during a practice session. Orbit looks for a new version when it opens, when it is shown again, and every hour while it stays open in front.
- **No connection:** "No connection", and beside it what waits to be saved: "3 changes to save" ("1 change to save"). Screen readers hear the first part only, as the number changes often. It shows when the browser loses the network, and also when the server does not answer although the browser says it is online, as on a Wi-Fi without internet (architecture.md §7). It goes away by itself. When the device has a network but Orbit has not reached the server for 30 s, **Reload** stands beside it, in case waiting is not enough. What waits stays on the device.
- **Cannot save:** "Cannot save right now", and beside it "3 changes" and **Reload**. It shows when there is a connection, but a change has not been saved after 15 s. Orbit goes on trying, and the notice goes away once it works.

Sign in and the no-access message show no banners. A new version found there waits, and its banner shows once you are signed in.

**Sign-in gate.** A device that remembers its account opens the app at once, with what it last saw, while the session is checked. On any other the shell shows its frame with skeleton content until the account is known. Signed out → Sign in. Signed in without access → the no-access message. Then the app. Sign in and the no-access message replace the frame at once, with no fade, so no empty page shows between them.

**A part that does not arrive.** The code of a screen loads when the screen is first opened. A screen that cannot open says "Could not open this screen."; when the app itself cannot start, it says "Orbit could not start." Both follow §1, Error.

**Unknown address.** An address with no screen shows "This page does not exist." as the page's heading, "The address may be old or mistyped." and **Go to Today**. The header shows only "Orbit", with no way back.

## 3. Sign in

- The logo, the app name, how Orbit works as three stops on a line (Capture, Check, Practise), and **Continue with Google**.
- While signing in, the button is busy. A closed popup does nothing. A network failure shows "Could not sign in. Check your connection and try again."; any other failure shows "Could not sign in. Try again in a moment."
- Sign-in waits at most 15 s while the page is in front. Then it stops waiting, shows the network message and frees the button (architecture.md §7). The popup takes the focus, or opens as a tab that hides the page, so choosing an account has no time limit; when the page is back in front, the 15-second wait starts again. After the wait, the message goes away when sign-in works or when the learner closes the popup; a failure adds nothing.
- Offline, the button is disabled with "Signing in needs a connection."
- **No access:** "This account does not have access to this copy of Orbit." with the account's email and **Use another account**. Orbit is allowlisted (ADR 0009); there is no request-access flow.

## 4. Today (`/`)

The place to start practice, to capture, and to see what waits in the Inbox. Three panels: from 64 rem Capture stands beside the other two, so all of them are in view; in narrower windows they follow each other in this order.

1. **Practice** (the one primary action of the screen):
   - Topic filter: a chip row with **All topics** (default) and each topic on the learner's list. Choosing one takes effect at once: its numbers come from the lists this device has. Only when more new cards wait than the list holds, and none of those it holds is in the topic, do the topic's own cards load first. Placeholders then stand in for the numbers and the button, and without a connection they stay until it returns. With English alone on the list there is nothing to choose between, so the row does not show.
   - Two numbers, each with its label: **Due** (the review time has come) and **New** (never practised). They count one card of each sibling group, as a session shows them. A "+" after New says that more wait than the list holds (architecture.md §3, read budget).
   - **Start practice** (primary, with its key where there is a keyboard). Keyboard: Enter or S. It is there whenever the filter has a card to practise, also at 0 due and 0 new: practice then goes on with cards that are not due yet (learning-model.md §7). It is there too when Orbit could not find out whether there is such a card; Practice then says what is wrong.
   - No card to practise: "No cards yet." and "Capture something to learn, then approve its card in the Inbox."; with a topic chosen: "No cards in this topic yet."; when only new cards wait and New cards at once is 0: "New cards are off." and **Open Settings**.
2. **Capture:** a text field with the placeholder "Word or question" (screen readers hear "Add a word, phrase or question"), the microphone, and **Save**. Enter saves, also without a connection (§11). Hint: "The AI drafts a card from what you save. Check it in the Inbox." After saving, focus stays in the field. If Undo fails: "Could not undo. You can discard the item in the Inbox."
3. **Inbox:** the first four items, as rows of the Inbox (§6) that open the item, how many are ready ("4 ready"), and **Open Inbox**. The rows leave out the Ready tag, as the count says it. Screen readers hear how many cards are being written, as in the Inbox. Hidden when the Inbox is empty.

No streaks, no history chart, no "you studied N days".

## 5. Capture

**Capture sheet** (Capture button, ⌘K or C anywhere):

- **Text** (required): the word, phrase, rule or question. Autofocus. Enter saves, from any field of the sheet.
- **Add context** (a disclosure, closed by default): **Sentence** it came from, and **Source** (a page or book).
- **Kind** (optional, segmented: Auto · Word · Grammar · Question). Default: Auto, which lets the AI decide. Word is also for phrases. A chosen kind is saved with the capture, in the same write, and the AI drafts the card for that kind.
- **Save** (primary, in the sheet's footer). The sheet closes at once, focus returns to where it was, and a toast says "Saved. The AI is drafting the card." with **Undo** (6 s). If Undo fails: "Could not undo. You can discard the item in the Inbox."
- Without a connection, Save works too, and the toast says "Saved on this device." The item is in the Inbox at once, and the AI drafts its card when the connection is back. A browser that keeps nothing for Orbit, as when its storage is full or blocked, says instead: "Not saved yet. Keep Orbit open until you are back online."
- A capture the server refuses: "Could not save “serendipity”." with **Try again**, wherever the learner is by then.
- Closing the sheet without saving keeps what was typed for the next time it opens, while the app stays open. The sheet opens on one item, or on Paste many when only Paste many holds text (the lines a save left, for example).
- **Paste many** (a link at the bottom): a large text field, "One item per line." It is saved while the sheet waits, so it needs a connection ("Saving needs a connection."). The count updates as the learner types ("12 items"), at most 200 at once; past that: "200 items, the most at once. The rest stay here for the next save." **Save 12 items**; then the sheet closes with "Saved 12 items. The AI is drafting the cards." (no Undo). Lines past 200 stay in the field: "Saved 200 items. Save again for the rest." A partial failure says "Saved 30 of 45. Try again to save the rest." and keeps only the unsaved lines in the field, so saving again never makes an item twice. These messages show under the count, in one status line that screen readers announce; if the sheet was closed before the save ended, a toast says them instead. **Add one item** goes back.

**Share target** (`/capture?title&text&url`, Android): saves at once with the shared text and the page as source, then shows "Saved to your Inbox." with the saved text, **Open Inbox** (primary) and **Undo**. After Undo: "Removed from your Inbox." with **Go to Today**. Nothing to save (an empty share): "There was nothing to save in what you shared." with **Go to Today**.

- **Asks first when it may have come from a link.** Any website can link to this address. So it saves at once only on Android, when the installed app was opened with no page named as its referrer, as a share opens it (architecture.md §6). Everywhere else, such as in a browser tab or in the installed app on a laptop, where Chrome opens links in the app, it shows "Save this to your Inbox?" with the shared text, "Source: …" when there is one, and "Orbit saves by itself only what you share from another app." Then **Save** (primary) and **Go to Today**. Save goes on as a share does. A reload or Back still asks, and saves nothing.
- **Focus.** **Save** and **Undo** each take their own button away. Focus then moves to the line at the top that says how it went ("Saved to your Inbox.", "Removed from your Inbox.").
- **Saved once.** The share leaves the address as it is saved, or as the page asks: the history entry is replaced (not added) and keeps the shared text with an item id made on the device. The save creates the item under that id only if no item has it yet. So a reload or Back never makes a second item: it shows the result again.
- **One account.** The entry also names the account. A result kept for another account is ignored, so its Undo never reaches the wrong Inbox.
- **Without a connection** it says "Saved on this device." instead (or "Not saved yet.", as above), until the connection is back. Undo works too.
- **Refused by the server:** the toast of a capture, as above.

## 6. Inbox

### List (`/inbox`)

- Items oldest first, so the learner checks them in the order they captured them. Lines pasted together keep their order, and so do related words and the parts of a split question. Each row: a tile with the kind's icon, the text, and one line under it that depends on the draft. The kind is known when the learner chose it, or once the card is ready; until then the tile shows a sparkle while the card is written, a clock while it waits, and an alert when it failed. The list shows what this device last saw at once, with what the learner did since.
  - Ready: what the card says: a word's translations, a grammar point's pattern, a question's answer. The tile is in the accent, and a wide row ends with a **Ready** tag.
  - Being written: "Writing the card", with a shimmer; the tile pulses.
  - Waiting for an automatic attempt: what happened, in the item's words ("The AI is busy.", below). Failed: "The AI could not write this card.", and under the row the reason and **Try again** ("Drafting needs a connection.").
  - Not written yet, without a connection: "Waiting for a connection."
- Screen readers hear one status for the whole list, "3 cards being written" (or "1 card being written"), once the number has stayed the same for 2 seconds: drafts that start or finish one after another, as after Paste many, are said once. The rows themselves are not read out on each change.
- Tapping a row opens the item.
- Empty: "Your Inbox is empty." and "Capture a word or a question, and its card appears here." An empty list on this device may be old, so with a connection a skeleton stays until the server says so too.

### Item (`/inbox/:id`)

The item is processed on one screen. From 64 rem it has two columns: the capture, the draft and Ask the AI on the left, and beside them one panel with the level, the topics and **Approve**, which stays in view while the card scrolls. In narrower windows everything is one column, in this order, with Approve in a bar at the bottom:

1. **Capture:** the text and context as captured, with **Edit** (saving a change drafts the card again; "Editing needs a connection."). In the edit form, ⌘/Ctrl+Enter saves and Escape cancels. **Approve** waits until the edit is saved or cancelled: "Save or cancel the edit first."
2. **The draft**, rendered as the card will look, by kind:
   - **Word or phrase:** term, US and UK IPA with play buttons (a card without IPA shows the play buttons only, and with no voice either, no pronunciation), register, senses with definition and each translation (with its note), examples, the word family with a **Learn this too** toggle on each member, typical mistakes.
   - **Grammar:** title, rule, pattern, examples, mistakes, translations, practice prompts.
   - **Learn this too** is a toggle chip at the end of each word family member. Hint, beside "Word family": "Learn this too adds the word to your Inbox when you approve this card." Nothing is saved when it is pressed. **Approve** captures the pressed members of the card as approved (a member removed by an edit is left out) as new Inbox items, siblings of the approved item, so a session never shows them next to it: "Added 2 related words to your Inbox." They are saved in one write, after the approval, under ids made once for it. If the server refuses them: "Could not add the related words to your Inbox." with **Try again**, which uses the same ids, so no word is added twice. A new draft clears the marks. They wait while the AI changes the card, as the change draws the family again.
   - Practice sentences (vocab gaps) and practice prompts sit behind a disclosure with their count, "Practice sentences (8)", so the answers are not in view while the learner reads the card.
   - **Question:** question, summary answer, key points, example (code in a code block). If the AI proposes a split: "This asks several things. Learn them as separate questions?" with the parts and **Split**, under the card.
   - **Split** replaces the item with one Inbox question per part, in one write, so the Inbox never holds both or neither. The parts keep the capture's source and context, stand where the question stood, in their order, and are drafted as questions; they are siblings, so a session never shows two of them. Edits, choices and marks of the question go with it. Split stays busy until the first part has arrived, then opens it in place of the question (Back does not return to it): "Split into 3 questions. The AI is drafting their cards." It waits for a connection ("Splitting needs a connection."), for an open capture edit ("Save or cancel the edit first.", as the capture text would be lost) and while the AI changes the card; a draft that changed meanwhile is refused as for Approve. **Approve** learns the question as one.
   - **Edit card** opens the card's fields in its place: the same parts in the same order, each a text field with the microphone (but for IPA), and each list with Add, Move up, Move down and Remove (DESIGN.md, List editor). Practice sentences and prompts stay behind their disclosure, which opens by itself while something in it needs a change. Each translation language of the learner has a field, so a missing one can be written in.
   - Edits are checked as they are typed (domain/edit.ts, within the limits of domain/content.ts), in the order the fields show. A field that needs a change says so under it ("Write the word or phrase."), and a row left blank is left out. On a card the learner writes themselves (below), a field says so only once they changed or left it, or after **Done**, so a new, empty card does not open full of messages. These messages are not read out while the learner types: a screen reader reads a field's message with the field. While the card needs a change, **Approve** waits and its hint gives the first reason, the one **Done** goes to: "Fix the card first. Write the word or phrase."
   - **Done** shows the card again, or, while it needs a change, shows every message and goes to the first field to fix. Like **Edit card**, it waits while the AI changes the card. Edits stay on this screen and are saved when the learner approves; while there are any, the draft says "Your changes are saved when you approve." A new draft (after editing the capture, Change kind, Draft again, or a change from another device) replaces them, like the level and topics. When a change from another device closes the fields the learner is typing in, focus goes to the notice that says so. When the control in use goes away and there is no notice, such as Try again on a failed draft, focus goes to the draft's heading. Focus the learner has moved elsewhere, or to the page, stays there.
3. **Ask the AI:** a composer below the draft ("Ask about this card, or ask for a change"), with the microphone. Two actions: **Ask** (an answer appears in a thread above, with **Add to notes**) and **Change the card** (the AI returns a revised card; changed parts are highlighted until the next edit).
   - One request at a time. While it runs, its place in the thread shows a shimmer ("Writing the answer", "Changing the card") and **Stop**. Stop never loses the learner's words: it removes the request and puts its words back in the composer, or, when the learner has written new words there, keeps the request in the thread with its words, marked "Stopped.". ⌘/Ctrl+Enter in the composer asks; it never approves.
   - **Add to notes** adds the answer at the end of the card's notes, as an edit. **Change the card** sends the card as it is on screen, with the learner's edits, so it waits while the card needs a change: "Fix the card first to ask for a change." While the AI changes the card, editing waits and so does **Approve**: "The AI is changing the card." The changed card replaces the one on screen ("The card was changed. The changed parts are highlighted.", or "The AI did not change anything.") and, like an edit, is saved with Approve. Only its content changes; the level and topics stay as chosen. A card of another kind is refused as an answer that was not usable.
   - A failed request shows the reason (§11) and **Try again**. Without a connection: "Asking the AI needs a connection." A new draft stops a change that is still running, as Stop does, in the same update that shows the new draft. Screen readers hear each answer, or what happened, also when it is the same as the last one.
4. **Decide**, below the draft:
   - **Level**: Recognize · Master (segmented), with the AI's suggestion preselected. The hint says what the two levels mean for the item's kind; for a word: "Recognize: you practise from the word to its meaning. Master: you also practise recalling the word from its meaning."
   - **Topics**, only for a question: chips for the topics on the learner's list, the suggested ones first and pressed. The list is kept in Settings (§9), and nothing here adds to it. A suggestion that is no longer on the list does not show. Up to 10 topics: "An item can have up to 10 topics." A word or a grammar rule has no such row: it is always in English (architecture.md §3, Topic).
   - A draft that changes while the item is open brings its own suggestions: the level and topics follow it again.
5. **The actions:** the menu and **Approve**, at the end of the panel from 64 rem, else in a bar that sticks to the bottom. There, level and topics stay in the page, not in the bar: together they would cover half of a phone screen and hide the card being checked.
   - **Approve** (primary). Keyboard: ⌘/Ctrl+Enter. The next Inbox item opens at once (the one below it in the list, else the first one left), or the list when none is left; the approval is saved in the background, also without a connection. The item leaves the Inbox at once, and its cards count on Today once the server has them. It also leaves the browser history, so Back does not return to it. Discard does the same.
   - **When the server refuses** an approval or a discard, the item is back in the Inbox and a toast says why: "“serendipity” changed on another device." with **Open** (the draft on screen was not the newest), "“serendipity” was handled on another device.", or "Could not save “serendipity”." with **Try again**. Several refused together, as after a while without a connection, share one toast for each reason: "2 items changed on another device." with **Open Inbox**, "2 items were handled on another device.", "Could not save 2 changes." with **Try again**.
   - In a menu: **Change kind to …** (one entry for each other kind), **Draft again**, **Discard** (red, last). While the learner has a card of their own (below), the menu has only **Discard**: a new draft would replace their card. **Cancel** drops their card, and the other entries come back. Discard opens the next item like Approve and shows "Item discarded." with **Undo**, which returns the item to the Inbox. Without a connection only Discard can be chosen.
- While the draft is being written, the draft area shows a skeleton with "Writing the card". When the draft arrives while the item is open, screen readers hear "The card is ready."
- A draft that waits for its next automatic attempt says what happened and "Orbit tries again within a few minutes." (the attempts come 30 s and 5 min after a failure, [architecture.md §5](architecture.md)). Advice the learner can act on stays: a blocked request says "The AI could not write this." and "Try different words. Orbit tries again within a few minutes.", a network error "Could not reach the AI." and "Check your connection. Orbit tries again within a few minutes.". Any other says "The AI is busy.", without the reason's own advice to try again later. A draft with no automatic attempt left says "The AI could not write this card." and the reason (§11). Both offer **Try again**, which asks the AI again now ("Drafting needs a connection."), and **Write it yourself**. A draft that is not written yet while there is no connection says "Waiting for a connection." and "The AI writes the card when you are back online.", with **Write it yourself** only: there is nothing to try.
- **Write it yourself** opens the card's fields in place of the draft, as **Edit card** does, empty and of the item's kind. The captured text is already in the word, the grammar point's title or the question, and each list that needs an entry has one empty row. Writing needs no connection, and neither does **Approve**. IPA is optional: most learners cannot type it. Only when the item's kind is not known (captured with Auto, or a draft asked for again), a **Kind** control (Word or phrase · Grammar · Question) with nothing chosen asks first: "Choose the kind of card to write.", and Approve's hint says "Choose the kind of card first." It stays above the card while the learner writes, and changing the kind keeps what was written for each kind. **Cancel**, next to **Done** and also at the kind, drops the learner's card and goes back to the draft; focus goes to the draft's heading. The card is checked and approved as an edited draft is, in the same write, with its level and topics (none suggested): "Your card is saved when you approve." **Ask the AI** works on it too.
- If the AI's draft arrives while the learner writes (an automatic attempt), their card stays on screen and none of it is replaced: "The AI has written a card too." with **Use the AI's card**. That shows the AI's card with its suggested level and topics, and "This is the AI's card. Your card is kept." with **Use your card**, which brings the learner's card back as they left it. **Approve** saves the card on screen. Screen readers hear "The AI has written a card too." once, when it arrives; switching between the cards is not announced. Before a kind is picked there is nothing to keep, and the AI's draft simply shows. A new draft (after editing the capture, Change kind, Draft again, or a change from another device) replaces the learner's card, as it replaces edits.
- If another device approved or discarded the item: "This item was handled on another device." with **Back to Inbox**. If it was edited elsewhere while open: "This item changed on another device. Check the new draft." and the new draft. An address with no Inbox item: "This item is no longer in the Inbox." with **Back to Inbox**.

## 7. Practice (`/practice?topic=`)

A focus screen: the route line on top (DESIGN.md, the signature element), the card in the middle, and the actions below it. On phones the card fills the screen and the actions sit at the bottom, within thumb reach. From tablets up (40 rem) the card has a height that it keeps, so the question, the answer and the next card do not make it jump, and the actions stay in one place right under it; under a card taller than the window they stick to its bottom edge, with a hairline above them only then. The buttons show their keys where there is a keyboard. Toasts show where they cover neither (DESIGN.md, Toast). Tab goes from the card to the actions. **Stop** sits before the route line, with the count ("3 of 12", below) after it.

**Starting.** Today's **Start practice** opens `/practice`; `?topic=<id>` keeps to one topic. Nothing else is handed over: Practice takes its cards from the same lists as Today, in the order of learning-model.md §7.

It opens with a card at once: the first one in that order whose content this device keeps (Today reads the content of the cards that come first ahead). The server says a moment later how that card is now: when it changed it is drawn again, and when it is gone or was practised on another device, the next card takes its place. When the server takes longer than 3 seconds, more of the kept cards take over.

**Going on.** Practice has no length. It shows one card after another until the learner stops, or until every card was shown. It prepares the next cards while the learner answers, ten at a time, so they are there when they are needed. Their items are read from the server, so every card shows its item's current content; a card whose item was archived meanwhile is left out.

**Without a connection** practice goes on with the cards whose content this device keeps, and grades are kept until they can be saved. **Use it in a sentence** needs the AI, so it is **Fill the gap** instead. When the connection is back, practice goes on with the server's cards.

- The cards that were due at the start have an end: the route line shows them, and the count says "3 of 12". After the last of them practice goes on with new cards and cards that are not due yet, so the count says only "Card 13", and one more stop always waits ahead.
- While it starts and no card is kept, a skeleton in the card's shape shows, with **Today** to leave.
- No card to practise, such as in a topic without cards: "No cards to practise." and "Cards you approve in the Inbox appear here." with **Back to Today**.
- No card left on this device, without a connection: "No cards on this device." before the first grade, "No more cards on this device." after it, both with "Practice goes on when you are back online." It then does, by itself.
- The next cards cannot be read: nothing changes while prepared cards are left, and the next card tries again. When none is left: "Could not load the next card." and "Check your connection and try again." with **Try again**, which goes on with the same session. **Stop** stays, also while it tries again.
- It cannot start: "Could not start the session." and "Check your connection and try again." with **Try again**. A read that fails because Firestore cannot reach its server is expected and is not reported in the console; one that fails for any other reason is, also offline.

**Each card** follows learning-model.md §8:

| Exercise | Shows | The learner | Then |
|---|---|---|---|
| Recognize | The word in a sentence (rotating example) | Thinks of the meaning, then **Show answer** (Space) | Definition, translations, IPA; **Forgot** (1) · **Remembered** (2) |
| Recall | Definition and the first translation | Thinks of the word, **Show answer** | The word, IPA with play; grade |
| Fill the gap | A gap sentence | Types (or speaks) the missing words, **Check** (Enter) | "Correct.", "Accepted, check the spelling.", or "Not correct." with the right answer; graded automatically, **Continue** (Enter) |
| Use it in a sentence | The word and its meaning | Writes a sentence, **Check** (Enter) | The AI's verdict ("Correct.", "Almost correct.", "Not correct."), correction and explanation; graded automatically. If the check fails or the connection is lost: "Could not check your sentence. Fill the gap instead." and the card becomes fill the gap |
| Apply (grammar) | A practice prompt (rotating) | Thinks or types (optional; Enter in the field shows the answer), **Show answer** | What they typed, the answer and explanation; grade |
| Answer (question) | The question | Answers from memory, **Show answer** | Summary and key points; grade |

- The card above the answer has a heading of its own on the screen, the exercise's instruction: "What does it mean in this sentence?", "Which word or phrase has this meaning?", "Fill the gap", "Use it in a sentence", "Use the rule", "Answer from memory". The card's title (the word, the rule or the question) can be the answer, so the card view leaves it out until then.
- A new card starts with focus in its answer field, or on its heading, so the keys work at once. Answer fields have the microphone, and nothing changes or marks what is typed: no spelling marks, autocorrect, automatic capitals or suggestions.
- Feedback is always shown before the next card (learning-model.md §6), and announced politely to screen readers.
- The next card shows as soon as a card is graded; the grade is saved in the background, also without a connection, and sent again until the server has it. It is never stored twice.
- A card that was practised on another device first keeps that grade ([ADR 0016](decisions/0016-first-grade-wins.md)): "“serendipity” was practised on another device.", or "3 cards were practised on another device." when several are refused together, as after a session without a connection. Any other grade the server refuses, such as for a card that is gone: "Could not save “serendipity”." The summary does not count these grades, and the cards do not come back in this session.
- A card that is damaged in storage is left out, and reported in the console once.
- A card graded Forgot comes back after at least three other cards (at once, when fewer are left), with its next example. A new card graded Remembered comes back once more when its next learning step is due, about 10 minutes later.
- **Stop** (Escape, also while typing an answer) ends the session at once and shows the summary; unfinished cards stay due.

**Summary:** "Session done", and three numbers, each with its label: **Cards**, **Remembered** and **Time** in minutes ("<1" for less than one). A session stopped before its first grade shows zeros; a grade the server refused does not count. Under them the cards graded Forgot, as a short list named **Forgot**. A card that came back counts once, by its first grade. **Done** goes back to Today. No praise, no score colours.

## 8. Library

### List (`/library`)

- Search by text. Filters: kind, level and topic as chips, one of each at a time, and state (active · archived) as a segmented control. A chosen chip is let go by pressing it again. **Clear filters** shows under them while one is chosen. The topics show once the learner's list has more than English on it.
- From 64 rem the filters stand in a panel beside the list, which stays in view. In narrower windows they wait behind **Filters**, a button beside the search, so the list starts right under it. Filters shows and hides them (it is a disclosure: `aria-expanded`) and says how many filters are chosen, as a badge that screen readers hear as "Filters, 2 chosen". It opens by itself when a filter becomes chosen without it, such as from the address or **Show archived**, but not for a search or a topic that no longer exists.
- Each row: a tile with the kind's icon, the term or title, under it what the card says (a word's translations, a grammar point's pattern, a question's answer), the level, and when it is next due. In a wide list the level and the due time stand in columns of their own; in a narrow one the due time ends the second line, and the level is for screen readers only. Archived items are shown only with the archived filter.
- One page at a time (ADR 0008); **Show more** loads the next page. The first page shows at once, as this device last saw it.
- Without a connection: the items this device has, and "The rest of the Library needs a connection." in place of **Show more**. When none of them fits the search or the filters: "Nothing matches on this device." and the same line. A row whose cards are not on the device leaves out when it is next due.
- Empty library, with no item in any state: "Your Library is empty." and "Approved cards appear here.", without the chips or Filters, which have nothing to choose from. With no active item but archived cards: "No active items." with **Show archived**, which the status line also says to screen readers. Captures discarded from the Inbox are archived, but they are not cards: with only those, the Library says "Your Library is empty." (with **Open Inbox** when the Inbox has items) and keeps the chips, as Archived lists the captures. When the archived items cannot be read, the same message shows with the chips, and Archived says what failed when chosen. Nothing found: "Nothing matches." with one button for what is set: **Clear search**, **Clear filters** or **Clear search and filters**.
- These buttons and **Show archived** leave with the list they belong to, so focus moves to the search field; where Filters shows, to Filters instead, as focus in the field would open the keyboard over the list. When the new list is an empty Library, which hides Filters, focus goes to the field.
- The search and the filters live in the address (`?q=&kind=&level=&topic=&state=archived`), so Back and reload keep them. Each change replaces the address entry, so Back leaves the Library instead of stepping through filters. The search is written after a pause in typing, or when focus leaves the field. A link to the Library without a search clears the field. A value that means nothing, such as a deleted topic, is ignored.
- Search compares without case or accents ("cafe" finds "Café") and treats every apostrophe alike. Every word must be found in the item: the term, title or question, the captured text, meanings and translations, or a question's summary. It looks through the items of the chosen state: when the page shown has fewer matches than rows, every item of the state is read and followed while a search or filter needs them, and the matches already found stay on screen meanwhile. Clearing them, or leaving the Library, lets go of the items after 30 seconds (architecture.md §3, reads).
- Rows show the due time in words: "Due in 5 days", "Due tomorrow", "Due now", or "New" while no card was practised. Archived items have nothing due. An archived row from the Inbox says "Discarded from the Inbox"; an item whose content cannot be read says "Could not be read".
- After **Show more**, focus moves to the first new row, or to the last row when nothing new was found. It does not move when the learner moved it meanwhile. Coming back from an item shows the same rows, and reads nothing again for a list of up to 120 rows (architecture.md §3, reads).
- An empty Library with items in the Inbox offers **Open Inbox**. A list that cannot be read: "Could not load the Library." with **Try again**.

### Item (`/library/:id`)

- The card as in the Inbox, read-only until **Edit card**. Pronunciation buttons work. Beside it from 64 rem, else after it, three things follow.
- **Next review:** each of its cards by name ("Word to meaning", "Meaning to word") and when it comes back; "Needs a connection." when this device does not have them.
- Actions: **Edit card**, **Level** (Recognize · Master; changing it adds or suspends the recall card, and the new level's memory target applies to each card from its next review), **Change topics** (a question only), **Archive** / **Restore**.
- An item whose stored content can no longer be read: "This card could not be read." with **Archive**. It has no **Edit card**: there is nothing to start from.
- **Edit card** (beside the kind, as in the Inbox) opens the card's fields in its place, the same editor as the Inbox's (§6): the same parts in the same order, the same microphones, the same checks and messages, and focus in the first field. **Save** and **Cancel** sit in a bar that sticks to the bottom of the screen while the fields scroll; in the fields, ⌘/Ctrl+Enter saves and Escape cancels. The kind cannot change here; that stays in the Inbox. An archived item's card can be edited too: its cards stay paused.
  - **Save** stores the card as checked and tidied (domain/edit.ts) in one write, closes the fields and shows the saved card at once, with focus back on **Edit card**: "Card saved." with **Undo**, which puts back the card the save replaced, as it was stored then. Nothing changed since the fields opened, or the card already says the same: the fields close and nothing is written. While the card needs a change, **Save** goes to the first field to fix, as **Done** does in the Inbox, and the line under it gives the reason: "Fix the card first. Write the word or phrase." While the card is saved, the fields and **Cancel** wait and **Save** shows it is busy, also when the learner leaves the item and comes back before the save ends. A failed save shows "Could not save. Try again." and keeps the fields open with the learner's words; focus goes back to the field it was in.
  - **Cancel** closes the fields without saving, with focus back on **Edit card**. When the learner had typed something, "Changes discarded." shows with **Undo**, which opens the fields again with their words and focus in the first one (on the item's screen, also when the learner has left it meanwhile).
  - An open edit stays open while the learner is on other screens, until it is saved or cancelled: coming back to the item shows the fields with the learner's words. It is kept in memory for the signed-in session only; reloading or closing the tab loses it, as for any field in the app.
  - Another device can change the card while the fields are open. **Save** and **Cancel** compare the fields to the card they opened from, so an edit left as it was writes nothing and says nothing, and the card shows the other device's change. When the learner did type, the fields keep their words and **Save** replaces that change (last write wins, architecture.md §7), and says so: "Card saved. It replaced changes from another device." with **Undo**, which puts the other device's card back.
- When a card comes back: "In 12 days", "Tomorrow", "Now", "Learning" (also relearning), "New" (not practised yet) or "Paused": all cards of an archived item, and a Recall card that the Recognize level no longer needs. For the second, a hint beside the title says why.
- **Level** and **Archive** / **Restore** show the change at once and save it; a failed save shows the stored state again with "Could not save. Try again." Quick level changes end with the last one saved.
- **Topics:** the item's topics by name, or "No topics yet." for a question without any. A word or a grammar rule says "English", which does not change. **Change topics** opens a sheet with the topics on the learner's list as chips, and **Save**. At most 10 topics; the sheet says so when the question has them. The list itself is kept in Settings (§9).
- **Archive** shows "Item archived." and **Restore** shows "Item restored.", each with **Undo**. A new Archive or Restore takes away the toast of the one before, as its Undo no longer applies, also when the learner left the item and came back. An archived item says its cards are paused.
- An item discarded from the Inbox shows its last draft (or the captured text) and **Move back to the Inbox**, with **Undo**.
- An item that is no longer in the Library: "This item is not in the Library." with **Back to Library**. An item back in the Inbox: "This item is in the Inbox." with **Open in Inbox**. An item that cannot be read from the server: "Could not load this item." with **Try again**.
- Without a connection, reading works and every change waits: "Changing this item needs a connection." **Edit card** waits too. Fields that are already open stay open, so nothing typed is lost, and **Save** waits: "Saving needs a connection."

## 9. Settings (`/settings`)

Grouped on one page, each change saved at once (no Save button). Each group is a title and a card; from 64 rem the titles stand in a column of their own beside the cards, so the page can be scanned. In a card each setting has its label at the start and its control at the end of the line, or under the label where there is no room. The group whose last change is stored shows a quiet "Saved" status by its title (a polite live region; no toast).

1. **Translations:** ordered list of up to 3 languages (default Uzbek, Russian), add, remove and reorder. Hint: "Up to 3 languages, in the order cards show them. New drafts use them; existing cards keep theirs."
   - Each row has **Move up**, **Move down** and **Remove**; focus stays on the moved language, and after a removal moves to the next row (or to the picker).
   - **Add a language**: a picker of the languages not chosen yet, and **Add**. With 3 languages the picker hides until one is removed. With none: "No languages. New drafts will have no translations."
2. **About me:** a text field (up to 500 characters) with the microphone. Hint: "A few lines about you. The AI uses them to write examples that fit your life." It saves after a 1-second pause in typing and when the learner leaves the field. A stored value never replaces words the learner has not saved yet, and the same text is not sent twice. If a save fails, the words stay in the field and the next pause, leaving the field or leaving the screen tries again.
3. **Practice:** new cards at once (0 · 5 · 10 · 20). Hint: "The next new cards come when you know these. 0 turns new cards off."
4. **Memory targets:** Recognize and Master, as percentages from 70% to 97% in steps of 1%. Hint: "The chance that you still remember a card when it comes back. Higher means more reviews. A change applies to each card from its next review." Each target has one too: "Cards you want to understand when you meet them." and "Cards you want to use or explain yourself." A new target reschedules nothing at once: each card of that level uses it from its next review on (learning-model.md §4). Each is a stepper (− value +): the range has 28 values, too many for a segmented control, and a stepper sets an exact value without the imprecision of a slider on a phone. Up and Down arrows step, Page Up and Page Down take ten steps, Home and End jump to the ends, and a typed value works too. A typed value that is not stored (an empty field, or one off the grid) gives way to the stored value when the learner leaves the field.
5. **Pronunciation:** accent (US · UK; hint: "Orbit plays words in this accent first."), voice for each accent (from this device) with a **Play a sample** button for each, and speed (50% to 150% in steps of 10%). The voices' hint: "Voices come from this device, and your choice is saved on it only. The device's speech settings may have more natural ones to add." The accent and speed are account settings; the voices work offline.
   - The most natural voices come first in each picker. Joke voices and robotic ones, which some devices have, are left out, unless the device has nothing else for the accent.
   - An accent the device has no voice for says "None on this device" in place of the picker and the sample, with the hint "You can add a voice in the device's speech settings." Some browsers list the voices a moment after the page asks, so until a voice is listed, or for 2 seconds, each picker shows a skeleton instead of this line.
   - Choosing a voice shows "Saved" at once: it is stored on this device. A write of another group that fails does not take it back; a failed change of Pronunciation (the accent, the speed) does.
   - A browser without speech: "This browser cannot play words aloud." The accent stays; voices, samples and speed are hidden.
   - A sample that fails: "Could not play the sample. Try another voice."
6. **Voice input:** what the microphones hear, and the speech model on this device. Hint: "Speak into any text field instead of typing. This device turns it into text itself: your voice is not sent anywhere." In a browser that cannot do it, the speech model says "Not supported by this browser", and only the engine's row stays with it.
   - **Languages:** "English, Uzbek, Russian". Hint: "English and your translation languages."
   - **Speech model:** its size, and **Download**, **Cancel** or **Remove**, as under a field (§1). Hint: "It knows your languages. This device downloads it once and keeps it." A new translation language may need another model: then the row, and the microphones, offer that download. Models that are no longer needed are removed. They are not removed by signing out.
   - **Engine:** "TinyASR", and **Licences**, which opens them in a new tab. The app must show them (ADR 0021).
7. **Appearance:** theme (System · Light · Dark). Hint: "System follows the light or dark setting of your device." A new theme shows at once, even while an earlier change is still being saved, and stays when the learner leaves Settings before it is stored.
8. **Topics:** the learner's one list, which every other screen chooses from ([ADR 0019](decisions/0019-topics-from-one-list.md)). Hint: "Questions get their topics from this list: the AI suggests some, and you choose. Words and grammar are always in English." *English* is always first, with "Words and grammar" beside it, and cannot change. The others follow by name, each with **Rename** and **Delete**.
   - **New topic**, a field with the microphone under the list, and **Add topic** (Enter). The name is tidied (spaces, one Unicode form) and at most 40 characters long. The field empties and keeps the focus for the next one, and the group shows "Saved". A name the list already has is refused under the field, as for a rename below, and so is a topic past the most the list can hold: "You can have up to 20 topics. Delete one to add another." A failed one says "Could not save. Try again." and keeps the name.
   - **Rename** opens a sheet with the name in a field. The name is tidied as a new topic's name is and cut at 40 characters. A name another topic has, ignoring case, spaces and the kind of apostrophe, is refused: "You already have the topic Travel." Topics are never merged; the learner deletes the one they do not want. The same topic in other capital letters is a rename. A question in the Inbox whose draft suggested the topic by its old name loses that suggestion; the learner can still choose the topic there. A stored rename shows "Saved", and focus returns to **Rename**; a failed one says "Could not save. Try again." and the sheet stays open.
   - **Delete** asks first, in a sheet: "Delete the topic Travel?" and how many items lose it, counted on the server: "12 items lose this topic. Their cards stay." ("1 item loses this topic. Its cards stay.", "No items have this topic."; when the count fails, "Its items lose this topic. Their cards stay."). Focus starts on **Cancel**. **Delete topic** removes the topic from every item and its cards, then deletes the topic (architecture.md §3, large writes). While it runs, the sheet says how far it is ("Removed from 15 of 45 items."); closing the sheet does not stop it. When it is done: "Topic deleted.", and focus moves to the next topic, else the one before, else the list.
   - A delete that stopped part way keeps the topic: "The topic is not fully deleted. Delete it again to finish." This covers a delete that changed some items, and one that changed them all but could not delete the topic itself. The sheet stays open and counts the items again. A delete that changed nothing: "Could not delete the topic. Try again."
   - A sheet whose topic was deleted on another device closes, and focus goes to the list of topics. A rename that reaches the server after such a delete stores nothing and says nothing.
9. **Your data:** **Export all data** downloads `orbit-export-YYYY-MM-DD.json` (hint: "One JSON file with everything you saved: items, cards, reviews, topics and settings."). Under it, always in view, what leaves the device ([ADR 0005](decisions/0005-gemini-via-firebase-ai-logic.md)), as three facts: **Sent to the AI** "What you capture, About me, your questions, practice sentences"; **Received by** "Google, Gemini API, free tier"; **Used by Google** "To improve its products; human reviewers may read it". A failed export: "Could not export your data. Try again."
10. **Account:** the email and **Sign out**. A failed sign-out: "Could not sign out. Try again in a moment."

**Saving.** Writes go one at a time, in the order of the changes; changes made while one is on its way are sent together next, so quick clicks end with the last choice stored. A failed save shows "Could not save. Try again." and the control shows the stored value again.

**Loading.** The settings show at once as this device last saw them. The controls that save wait until the server's have arrived: a change made from an old copy, such as a list of languages, would replace what another device stored (architecture.md §3, first values). On a device without a copy the groups are skeletons, never the defaults. Your data and Account need no settings, so they work meanwhile.

**Signing out** removes from the device what it keeps for the learner. So it first saves what waits, for up to 10 seconds, with **Sign out** busy. If something is left, a sheet asks "Sign out and lose 3 changes?" with "They are not saved yet. Orbit saves them when you are back online." ("Sign out and lose 1 change?", "It is not saved yet. Orbit saves it when you are back online."), **Cancel**, where focus starts, and **Sign out** (red). Only this removes changes that are not saved. When a session ends in any other way, or another account signs in, they stay on the device and are saved when their account is back.

**Without a connection.** One line at the top says "Saving and exporting need a connection.", and the controls that save or export are disabled. Each group repeats its own reason for screen readers only, so a learner who jumps to a group by its heading hears why: "Saving needs a connection." (Your data: "Exporting needs a connection."). In an open topic sheet, **Save** says "Saving needs a connection." and **Delete topic** says "Deleting needs a connection." Voices, samples, voice input and Sign out still work; only the download of a speech model waits: "Downloading needs a connection."

## 10. Keyboard shortcuts (laptop)

| Key | Where | Action |
|---|---|---|
| ⌘K / Ctrl+K, C | Anywhere | Capture |
| G then T, I, L, S | Anywhere | Go to Today, Inbox, Library, Settings |
| Enter, S | Today | Start practice |
| Space | Practice | Show answer |
| 1, 2 | Practice | Forgot, Remembered |
| Enter | Practice | Check, Continue |
| Escape | Practice | Stop |
| ⌘/Ctrl+Enter | Inbox item | Approve |
| ⌘/Ctrl+Enter, Escape | Inbox item, editing the capture | Save, Cancel |
| ⌘/Ctrl+Enter | Inbox item, in the Ask the AI composer | Ask |
| / | Library | Search (Escape in the field clears it) |
| ⌘/Ctrl+Enter, Escape | Library item, editing the card | Save, Cancel |
| Enter, Escape | Voice input: a field that listens | Stop listening, take back what was said |
| ? | Anywhere | Show these shortcuts |

- The buttons these keys press show them where there is a keyboard and a mouse, in a window of at least 40 rem: **Capture**, **Start practice**, the buttons of Practice, **Approve** and **Save** (DESIGN.md, Buttons).
- The second key of G then T, I, L or S counts for 1.5 s after G.
- A letter shortcut also works when another keyboard layout (such as Cyrillic) is active: the key at the letter's place on a Latin keyboard counts.
- None fires while typing in a field, working in a menu or list, or in an open sheet; ⌘K / Ctrl+K follows the same rule. Escape and ⌘/Ctrl+Enter are the exceptions in a field (§1): on Practice, Escape stops and Enter or ⌘/Ctrl+Enter checks the answer. A focused checkbox, radio button or slider does not count as a field: it uses only Space and the arrow keys. The app-wide shortcuts take their keys before a screen sees them, so the S of G then S opens Settings and does not also start practice on Today.

## 11. Messages

| Situation | Message |
|---|---|
| AI `quota` | "The AI has reached its limit for now. Try again in a few minutes." |
| AI `network` | "Could not reach the AI. Check your connection." |
| AI `unavailable` | "The AI is busy. Try again later." |
| AI `blocked` | "The AI could not write this. Try different words." |
| AI `invalid-output` | "The AI's answer was not usable. Try again." |
| AI `failed` | "The AI could not answer. Try again later." |
| Microphone denied | "Orbit cannot use the microphone. Allow it in your browser settings." |
| No microphone | "No microphone was found." |
| Microphone in use, or stopped | "The microphone is not available. Another app may be using it." |
| Microphone without any sound, as when it is switched off | "The microphone gives no sound. Check that it is on." |
| Nothing heard | "Nothing was heard. Try again a little closer to the microphone." |
| Voice input did not start, or broke | "Could not listen. Try again." |
| Speech model downloaded | "Voice input is ready." |
| Speech model not downloaded | "Could not download. Check your connection and try again." with **Try again** |
| No room for the speech model | "There is no room on this device. Free some space and try again." with **Try again** |
| No connection | "No connection", with "3 changes to save" while changes wait, and **Reload** after 30 s with a network |
| Changes cannot be saved, with a connection | "Cannot save right now" and "3 changes", with **Reload** |
| In place of what only the server has | "This needs a connection." and "It opens when you are back online." |
| An action that needs a connection | "Editing needs a connection.", and in the same words Saving, Drafting, Splitting, Asking the AI, Deleting, Exporting, Downloading, Signing in |
| Orbit could not start | "Orbit could not start." with **Try again** or **Reload** |
| A screen could not open | "Could not open this screen." with **Try again** or **Reload** |
| Save failed | "Could not save. Try again." |
| Item captured | "Saved. The AI is drafting the card." with **Undo** |
| Item captured without a connection | "Saved on this device." with **Undo** |
| The same, when the browser keeps nothing | "Not saved yet. Keep Orbit open until you are back online." with **Undo** |
| Undo of a capture failed | "Could not undo. You can discard the item in the Inbox." |
| A capture, an approval or a discard could not be saved | "Could not save “serendipity”." with **Try again** |
| A grade could not be saved | "Could not save “serendipity”." |
| Several changes could not be saved | "Could not save 3 changes." with **Try again** |
| An approval or a discard of an item handled elsewhere | "“serendipity” was handled on another device.", or "3 items were handled on another device." |
| An approval of a draft that changed elsewhere | "“serendipity” changed on another device." with **Open**, or "3 items changed on another device." with **Open Inbox** |
| Card practised on another device | "“serendipity” was practised on another device." |
| Several cards practised on another device | "3 cards were practised on another device." |
| Session could not start | "Could not start the session." and "Check your connection and try again." |
| The next cards could not be read | "Could not load the next card." and "Check your connection and try again." |
| No card left to practise without a connection | "No cards on this device." or "No more cards on this device.", and "Practice goes on when you are back online." |
| Sentence check failed | "Could not check your sentence. Fill the gap instead." |
| Export failed | "Could not export your data. Try again." |
| Topic name taken | "You already have the topic Travel." |
| Topic list full | "You can have up to 20 topics. Delete one to add another." |
| Topic deleted | "Topic deleted." |
| Topic delete stopped part way | "The topic is not fully deleted. Delete it again to finish." |
| Topic delete failed | "Could not delete the topic. Try again." |
| Sign-out failed | "Could not sign out. Try again in a moment." |
| Signing out would lose changes | "Sign out and lose 3 changes?" and "They are not saved yet. Orbit saves them when you are back online." |
| Voice sample failed | "Could not play the sample. Try another voice." |
| Handled elsewhere | "This item was handled on another device." |
| Changed elsewhere | "This item changed on another device. Check the new draft." |
| Draft not written yet, without a connection | "Waiting for a connection." and "The AI writes the card when you are back online." with **Write it yourself** |
| Draft waits for an automatic attempt | "The AI is busy." and "Orbit tries again within a few minutes." with **Try again** and **Write it yourself** |
| Draft waits, the request was blocked | "The AI could not write this." and "Try different words. Orbit tries again within a few minutes." |
| Draft waits, the AI could not be reached | "Could not reach the AI." and "Check your connection. Orbit tries again within a few minutes." |
| Draft failed, no automatic attempt left | "The AI could not write this card." and the reason, with **Try again** and **Write it yourself** |
| Writing a card whose kind is not known | "Choose the kind of card to write."; Approve's hint: "Choose the kind of card first." |
| Card written by the learner | "Your card is saved when you approve." |
| The AI's draft arrived after the learner's card | "The AI has written a card too." with **Use the AI's card** |
| The AI's card shown, the learner's kept | "This is the AI's card. Your card is kept." with **Use your card** |
| Not in the Inbox | "This item is no longer in the Inbox." |
| Edit still open | "Save or cancel the edit first." |
| Card needs a change | "Fix the card first." and the first field's message, such as "Write the word or phrase." |
| Card edited | "Your changes are saved when you approve." |
| Change asked for a card that needs a change | "Fix the card first to ask for a change." |
| The AI is changing the card | "The AI is changing the card." |
| The AI changed the card | "The card was changed. The changed parts are highlighted." |
| The AI changed nothing | "The AI did not change anything." |
| Answer added to notes | "Added to notes." |
| A request stopped, its words kept in the thread | "Stopped." |
| Related words added | "Added 2 related words to your Inbox." ("1 related word" for one) |
| Question split | "Split into 3 questions. The AI is drafting their cards." |
| Related words not added | "Could not add the related words to your Inbox." with **Try again** |
| Item discarded | "Item discarded." with **Undo** |
| Undo of a discard failed | "Could not undo. You can restore the item in the Library." |
| Pronunciation failed | "Could not play the word. Try again." |
| Library cannot be read | "Could not load the Library." with **Try again** |
| More of the Library, without a connection | "The rest of the Library needs a connection." |
| Nothing found among the items on this device | "Nothing matches on this device." and "The rest of the Library needs a connection." |
| Library item cannot be read | "Could not load this item." with **Try again** |
| Not in the Library | "This item is not in the Library." |
| Library item in the Inbox | "This item is in the Inbox." |
| Stored content unreadable | "This card could not be read." |
| Item archived | "Item archived." with **Undo** |
| Item restored | "Item restored." with **Undo** |
| Discarded item moved back | "Item moved back to the Inbox." with **Undo** |
| Undo of an archive failed | "Could not undo. You can restore the item in the Library." |
| Undo of a restore failed | "Could not undo. You can archive the item in the Library." |
| Undo of a move back failed | "Could not undo. You can discard the item in the Inbox." |
| Library card saved | "Card saved." with **Undo** |
| Library card saved over a change from another device | "Card saved. It replaced changes from another device." with **Undo** |
| Library card edit cancelled with changes | "Changes discarded." with **Undo** |
| Undo of a Library card save failed | "Could not undo. You can edit the card in the Library." |
