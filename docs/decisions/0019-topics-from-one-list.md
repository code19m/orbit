# 0019. Take topics from the learner's list only, and keep every word in English

- Status: Accepted
- Date: 2026-12-24

## Context

A topic was a free label. The AI suggested up to three for each draft: the learner's own names when they fit, and new ones when they did not. Approving a card created every suggested topic that did not exist yet. So the list grew with the cards, with names that fit only a few of them. A list like that is no filter: the learner has to read it to use it, and tidy it by hand.

For words it also sorts by the wrong thing. The learner studies English words to learn English. A word's meaning, register and family are on its card, and the kind is already a filter.

The owner asked for one topic for English words, a strict list the AI can only choose from, all current words in English, and the other topics gone.

## Decision

- **One list, kept by the learner in Settings.** A topic is made there and nowhere else: not by the AI, not by an approval, not in the Library. The list has at most 20 topics.
- **English is always on the list,** first, and cannot be renamed or deleted.
- **Words and grammar rules are English and nothing else.** The kind decides it (`topicIdsFor` in `domain/topics.ts`), so there is no choice to make on a word.
- **Study questions get topics from the list,** any number up to 10, or none. The AI sees the list and can only answer with names on it: they are the `enum` of the answer's schema, and a name that is not on the list is dropped.
- **The id says where a topic came from.** English is `topics/english`, and a topic the learner adds is `topics/list-…`. Any other id is a topic from before this decision.
- **Stored data moves by itself.** When the app finds topics from before, it moves the learner's data in the background: approved words and grammar rules get English, with their cards; questions lose the old topics; the old topics are deleted. A question that had an old topic named *English* keeps English. It needs no step from the learner, can stop and start again at any point, and changes nothing when it runs again (`moveToTopicList` in `data/topics.ts`).

## Alternatives considered

- **Tell the AI to reuse topics more strictly:** a prompt is a wish. Names would still drift, only slower.
- **A list written into the app, the same for everyone:** the owner's study questions are about their own field, and another learner's are not. English is the only topic Orbit knows.
- **No topics on words at all:** the filters on Today and in the Library could then not show words only, or a study session without them.
- **Let the learner choose topics for words too:** the choice would come back on every word, for a filter that English words do not need.
- **Keep the old topics on questions:** they were made up in the same way. The owner asked for a clean list, and a question can be given a topic again in the Library.
- **Move the data with a script:** Orbit has no server, and only a signed-in learner can write their data. The app does it with the learner's own access.

## Consequences

- Approving a word takes one decision less, and the topic filter stays short enough to use. With English alone on the list there is nothing to choose between, so the filters do not show.
- **The move cannot be undone.** Old topics and what they were attached to are gone after the first start with this version. *Export all data* before the update keeps a copy.
- The move reads each item, card and topic once, and writes only what changes. It runs at most once per start of the app.
- An earlier version of the app that is still open on another device can store data the old way after the move: a topic of its own, or a word without a topic. So every start looks for both, which reads one document more, and moves them too. One case stays: a word that such a version gives another topic of the new list. It gets English the next time its level or status changes.
- The list goes to the AI with every draft of a question, which is one reason for the limit of 20. Gemini may refuse a schema that is too complex (architecture.md §5).
- Another study language would need its own fixed topic, next to English (`lang` on the item).
