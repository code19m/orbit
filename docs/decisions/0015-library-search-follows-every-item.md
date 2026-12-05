# 0015. Library search follows every item of a state while it needs it

- Status: Accepted
- Date: 2026-12-05

## Context

[ADR 0008](0008-online-only.md) says screens query only what they show: "one page of the library". The Library list (screens.md §8) follows one page per state (active or archived), newest first, and runs search and filters on the device, over that page. A search for an older item finds nothing there.

Firestore cannot search for words inside the text of a document, and Orbit has no server ([ADR 0004](0004-firebase-only-backend.md)), so search must look through the items on the device.

How Firestore bills a listener (firebase.google.com/docs/firestore/pricing):

- A new listener reads its whole result once. After that, each document that is added or changed is one read.
- Orbit uses the memory cache (ADR 0008). Without offline persistence, a listener that disconnects and reconnects is billed as a new query, so it reads its whole result again.
- The free quota is 50,000 document reads a day (firebase.google.com/docs/firestore/quotas).

## Decision

- **When a search or filter needs older items, the list follows every item of the state.** That is when it finds fewer matches than the rows it shows and older items exist. The page's listener becomes one for the whole state (`libraryStream(store, status, 'all')`). This amends ADR 0008's "one page of the library" for this case only; everything else in ADR 0008 stands.
- **It is held only while the Library needs it:** while the list shows a search or filter, and while an item opened from the list is open, so that Back to the search reads nothing again (`holdAll` and `stay` in `features/library-session/session.tsx`).
- **It is let go after 30 seconds** (`LET_GO_AFTER_MS`), once the search and filters are cleared or the learner leaves the Library. The state then goes back to one page, long enough for the rows the list without filters shows. A search within those 30 seconds reads nothing more. Clearing a search to type another is common, and changing filters can pass through "no filter"; the 30 seconds keep both from reading the state again.
- Until a new page arrives, the list keeps the page it has, and a search typed meanwhile shows its matches there.

## Cost

- **About one read per item of the state when such a search starts,** and again on each reconnect while it is held. A Library of 2,000 active items costs about 2,000 reads for each search that needs older items, 4% of the free daily quota.
- Each change to an item of that state while it is held: one read, as for any listener.
- Going back to a page after the 30 seconds: one page of reads.

## Alternatives considered

- **Grow the page until the search finds enough,** as Show more does: each longer page is a new listener that reads the newest items again, so a search for an old item reads up to about twice the state.
- **Keep the whole state followed for the rest of the session:** later searches read nothing, but every reconnect for the rest of the session reads the whole state again, even when nobody searches.
- **One read of the whole state (`getDocs`) for each search:** reads the state for every search, and the results do not follow changes made on the other device.
- **Let go at once, with no 30 seconds:** clearing a search to type another, or changing filters through "no filter", would read the whole state each time.
- **A search index** (a server, or a service such as Algolia): needs a server or a new service ([ADR 0004](0004-firebase-only-backend.md)), and costs more than this for one learner.
- **Firestore queries:** they cannot find a word inside a field. Prefix queries on the term would miss meanings, translations and captured text.

## Consequences

- Search finds old items, not only the newest page.
- Each search that needs older items costs about one read per item of the state. If Libraries grow to tens of thousands of items, a search index becomes worth its own ADR.
- A rare race: a search typed in the moment after the 30 seconds end, before the shorter page arrives, shows its matches from the old page, then a skeleton, then reads every item again.
