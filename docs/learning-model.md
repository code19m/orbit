# Learning model

This document explains **how Orbit teaches and why**. Every rule here comes from memory research or from a deliberate product choice; both are named. Code that schedules, selects exercises or grades answers must follow this document. If the code and this document disagree, fix one of them in the same pull request.

- Status: accepted for v1
- Related: [PRODUCT.md](../PRODUCT.md), [architecture.md](architecture.md), [ADR 0006](decisions/0006-fsrs-two-button-grading.md), [ADR 0007](decisions/0007-items-cards-levels.md)

## 1. The loop

```mermaid
flowchart LR
  C[Capture] --> I[Inbox]
  I -->|AI drafts in background| D[Draft]
  D -->|learner approves or adjusts| A[Item + cards]
  A --> P[Practice]
  P -->|FSRS schedules the next review| P
```

| Step | What happens | Research behind it |
|---|---|---|
| **Capture** | Save raw text, plus the sentence it came from if available. Nothing else is asked. | Context and source are the strongest cues for later recall, and they cost nothing at capture time. |
| **Process** | The AI drafts the card. The learner reads it, edits it, and asks follow-up questions. | Working with material yourself is learning in its own right: the *generation effect* (Slamecka & Graf, 1978). Approving a card is the first study session. |
| **Practise** | Retrieve from memory at spaced intervals. | *Retrieval practice* (Roediger & Karpicke, 2006) and *spacing* (Cepeda et al., 2006) are the two techniques rated "high utility" by Dunlosky et al. (2013). |

Processing is never forced. The Inbox is a place the learner visits by choice (see §7).

## 2. Item kinds

An **item** is one thing the learner wants to remember. Its **kind** decides what the AI drafts and how it is practised.

| Kind | Examples | The AI drafts |
|---|---|---|
| `vocab` | *meticulous*, *take for granted*, *put off* | 1–2 senses that matter (the sense from the captured sentence first), a simple English definition, closest equivalents in each translation language with a note on where they differ, pronunciation (IPA for American and British English), 3–5 short examples (one personalised), word family and set phrases, typical mistakes and look-alikes, register, and 6–8 fill-the-gap sentences |
| `grammar` | *Third conditional*, *since vs for* | The rule in plain words, the pattern, examples, typical mistakes, how the learner's languages express the same idea, and 6–8 practice prompts with answers and short explanations |
| `question` | *Why is a model API considered stateless?* | A 1–2 sentence summary answer, 3–6 key points, an optional example (code allowed), and, if the question asks several things, a proposal to split it |

The kind is detected by the AI on the first draft. The learner can change it in the Inbox, and changing it drafts the card again.

## 3. One card, one fact

> **Understand together, practise apart.**

A card that tests several facts cannot be graded honestly. If the learner remembers *regarding* but not *with regard to*, there is no correct grade, so the scheduler gets wrong information. This is the *minimum information principle* (Woźniak, 1999).

At the same time, related forms are easier to understand side by side. Knowing a word family speeds up vocabulary growth (Bauer & Nation, 1993). Orbit does both:

1. **The draft shows the family together.** For *regard*: *regarding, regardless (of), with regard to, in this regard, best regards, regard X as Y*.
2. **"Learn this too" next to each member.** Each one the learner ticks becomes its **own item**, with its own draft, linked to the original (`parentId`).
3. **Linked items are siblings.** Practice never shows two siblings in the same session, so one card cannot give away another's answer.

**Avoid learning near-synonyms at the same time.** Learning semantically close new words together slows learning through *interference* (Tinkham, 1993). The AI flags look-alikes on the card ("*regardless*, not *irregardless*") instead of creating cards for them all.

The same rule applies to questions. If the learner writes *"Explain how LLMs are served: serving engine, batching, KV cache"*, the draft proposes three questions instead. **Split** makes each its own item, and the parts are siblings like the members of a word family.

## 4. Levels: Recognize and Master

Instead of a vague priority, each item has one of two **levels**, set at approval. The AI suggests the level; the learner decides.

| | **Recognize** | **Master** |
|---|---|---|
| Goal | Understand it when you meet it | Use it, or explain it yourself |
| Vocabulary cards | `recognize` only | `recognize` + `recall` |
| Grammar and question cards | One card, reviewed less often | One card, reviewed more often |
| FSRS desired retention (default) | **0.85** | **0.92** |
| AI suggests it for | Rare, literary or field-specific words; background facts | Everyday words; core concepts |

**Why direction matters.** Learners get good at the direction they practise (Webb, 2009):

- **Receptive practice** (English → meaning) builds understanding.
- **Productive practice** (meaning → English) builds active use, and it is harder.

So only items the learner wants to *use* pay the cost of the second direction.

**Why desired retention.** It is the probability of recall at which FSRS schedules the next review. A higher target means shorter intervals, more reviews and stronger memory. Mapping levels to retention makes "priority" a real scheduling input, not a label. The learner can change both defaults in Settings.

**When a target changes.** Each review uses the Settings target for the level the item had when the session started. So a new target in Settings, or a new level for an item, applies to every card of that level **from the card's next review**: the interval after that review follows the new target. Due dates do not move at once; moving them all together could bring many reviews on one day. Each card stores the target its last review used.

## 5. How scheduling works (FSRS)

Orbit uses FSRS (the Free Spaced Repetition Scheduler; Ye et al., 2022) through `ts-fsrs` v6, with the FSRS-7 model (the library default). For every card it tracks three numbers:

- **Difficulty (D):** how hard this card is for this learner, from 1 to 10.
- **Stability (S):** how strong the memory is, in days. A higher S means slower forgetting. FSRS-7 combines a fast and a slow memory trace, so S is a measure of strength, not the exact day recall reaches a given level.
- **Retrievability (R):** the chance of recall right now. It falls over time along the forgetting curve.

**How intervals grow:**

- A review is scheduled for when R is expected to drop to the desired retention of the card's level (§4).
- A successful review at that moment raises S sharply, so intervals grow. For example, at the Master target (0.92) with every review remembered: 10 minutes → about 5 days → about 20 days → about 2 months → about 6 months.
- A failed review lowers S, and the card returns soon through short relearning steps.

**Late reviews are fine.** FSRS models them correctly: remembering after a long gap raises S *more*. Missing days creates no debt and breaks nothing. This is what makes the no-pressure principle safe.

v1 uses the default FSRS parameters. Personal parameter optimisation from the review log is a later improvement; the review log is stored from day one so it remains possible.

## 6. Grading

**Two buttons: Forgot and Remembered.**

- *Hard* and *Easy* buttons invite inconsistent self-grading.
- FSRS performs well with pass/fail input.
- Two buttons make every review faster.

Keyboard: `1` = Forgot, `2` = Remembered.

Some exercises grade themselves:

| Exercise | Graded by | Rule |
|---|---|---|
| Fill the gap (typed) | The client | Matches the answer or an accepted alternative after normalisation (case, whitespace, punctuation, curly quotes and apostrophes). One typo is allowed inside one word of 5+ letters and is shown as "Accepted, check the spelling". A known look-alike is never a typo: a word from the card's word family or its common mistakes, such as *affect* for *effect*. |
| Use it in a sentence | The AI (online only) | `correct` or `minor issue` → Remembered; `wrong` → Forgot. The correction is always shown. |
| Everything else | The learner | Two buttons. |

**Feedback is always shown** after an answer. Retrieval without feedback lets errors persist (Butler & Roediger, 2008).

**A grade builds on the schedule the session read.** It is stored only while the card's last review is still the one the session saw. If the card was practised on another device in the meantime, that review stands: this grade is not stored, the card is skipped with a short notice, and the summary does not count it. A grade saved again after a lost answer is stored once, with the rating it was stored with first.

## 7. Sessions

**One tap starts a session.** There is no daily quota and no setup screen. The only choice on Home is the topic: all topics (the default) or one. Before it starts, Home shows the session's size, for example *16 cards · about 10 min*. A finished session offers **Practise more**, which builds the next session from what is left. Cards practised in this sitting and their siblings are left out.

Two settings shape every session. Most learners never change them.

| Setting | Options | Default |
|---|---|---|
| Session length | 5 · 10 · 20 min | 10 min |
| New cards per session | 0 · 5 · 10 · 20 | 10 |

### Building a session (deterministic, unit-tested)

1. **Candidates:** cards that are due (`due ≤ now`), not suspended and match the topic filter.
2. **Order:** lowest current retrievability first, so the cards closest to being forgotten come first. Ties go to the earliest due date. Stopping early therefore never skips the most urgent cards.
3. **Siblings:** at most one card per sibling group per session (see §3). Deferred cards are not rescheduled.
4. **Fill by time:** add due cards while the sum of estimated durations fits the session length.
   - Stop at the first card that does not fit, so a shorter, less urgent card never replaces a more urgent one. The first card is always added.
   - Estimate per card = the median time of that exercise type in the learner's last 200 reviews, once there are at least 10 of that type.
   - Defaults before enough history exists: recognize 8 s, recall 12 s, fill the gap 20 s, use it 60 s, apply 25 s, answer 30 s.
5. **New cards** (approved, never practised) fill the time that is left, in approval order, up to the per-session limit.
   - Due cards always come first. When many cards are due, new cards wait, so reviews never pile up.
   - A new card's estimate is doubled to cover its learning steps.
6. **Interleave:** reorder so neighbouring cards differ in topic or kind where possible, looking at most three places ahead so the urgency order is kept. A card passed over twice is taken next, so no card drifts far from its place. Mixing types helps learning (Rohrer & Taylor, 2007).
7. **Relearning inside a session:** a card graded *Forgot* comes back after at least three other cards, following FSRS short-term steps.
8. **When time runs out:** the current card finishes, then the summary appears. The learner can also stop at any card. Nothing is lost; unfinished cards stay due.
9. **Nothing to practise in the filter** (no due and no new cards): Orbit offers **Practise ahead**, which reviews the not-yet-due cards with the lowest retrievability. Early reviews are recorded normally; they raise stability less.

## 8. Exercises grow with memory strength

The exercise for a card depends on its current stability S:

| Card | S < 7 days | 7 ≤ S < 30 days | S ≥ 30 days |
|---|---|---|---|
| Vocab `recognize` | See the word **in a sentence** → recall the meaning | Same, with a different example each time | Same |
| Vocab `recall` (Master) | See the definition and translation → recall the word | **Fill the gap** (typed) | **Use it in a sentence** (AI-checked; falls back to fill the gap if the check fails) |
| Grammar `apply` | Practice prompt → answer → check | Same, a different prompt each time | Same |
| Question `answer` | Question → answer from memory → check against the key points | Same | Same |

**Rotating examples and prompts.** A card shows a different example or prompt on each review. This stops the learner from remembering one sentence instead of the word or rule (*encoding variability*; Glenberg, 1979). All of them are stored with the card, so practice needs no AI calls except the sentence check.

**Self-reference.** Examples use the learner's *About me* text ("software developer in Tashkent…"). Information about yourself is remembered better (Rogers, Kuiper & Kirker, 1977).

## 9. Translation languages

- Translation languages are a **setting**: an ordered list of 0–3 languages, default `["uz", "ru"]`. Nothing is hard-coded.
- The draft prompt receives the current list. Each card stores its equivalents **keyed by language code**, so changing the setting never breaks existing cards. New drafts use the new list; *Draft again* in the Inbox applies it to an item there. An approved card keeps its equivalents, and the learner can add one by editing the card.
- The prompt asks for the **closest equivalent**, not a list of loose synonyms, plus **one line on where it differs**. Example: *regard as* ≈ *hisoblamoq* / *считать*, but *with regard to* ≈ *…ga nisbatan* / *относительно*.
- Definitions stay in simple English, so practice keeps the learner inside English. Translations anchor the meaning precisely.

## 10. Voice

- **Hearing a word.** A vocab card shows its IPA in American and British English, each with a play button. IPA is optional on a card the learner writes, as most learners cannot type it; without it the card shows the play buttons only. The default accent is a setting. Hearing the word links its sound to its spelling and meaning; it is not a review and does not change the schedule.
- **Speaking instead of typing.** Every text field accepts voice: capture, Inbox edits, questions to the AI, and typed answers in practice. The learner checks the transcript before it is saved or graded.
- **Spoken answers are graded as text.** In fill-the-gap and use-it-in-a-sentence exercises, the transcript goes through the same rules as a typed answer (§6). Pronunciation itself is not scored.

## 11. Deliberately not included

| Not included | Why |
|---|---|
| Streaks, quotas, reminders, "you missed N days" | Conflict with principle 4 (respect autonomy). Habit is the learner's responsibility. |
| *Hard* and *Easy* grades | See §6. |
| Choosing time and new items before each session | A choice before every session is friction. Cards are ordered by urgency, so any length is safe, and Settings covers the rare need to change it. |
| Separate decks | One mixed queue helps learning (interleaving). Topics filter sessions when the learner wants focus. |
| A hands-free listening mode | Listening is exposure, not retrieval, and it cannot be graded safely. Practice time is better spent on recall. |
| Pronunciation scoring | A transcript cannot judge pronunciation. Scoring it needs phoneme-level analysis that Orbit does not have. |
| Multiple-choice exercises | They test recognition of distractors, not recall, and they are weaker for retention than recall. |
| Notes or long-form documents | Orbit stores what to *remember*, not learning materials. |

## References

- Bauer, L., & Nation, P. (1993). Word families. *International Journal of Lexicography, 6*(4), 253–279.
- Butler, A. C., & Roediger, H. L. (2008). Feedback enhances the positive effects and reduces the negative effects of multiple-choice testing. *Memory & Cognition, 36*(3), 604–616.
- Cepeda, N. J., Pashler, H., Vul, E., Wixted, J. T., & Rohrer, D. (2006). Distributed practice in verbal recall tasks: A review and quantitative synthesis. *Psychological Bulletin, 132*(3), 354–380.
- Dunlosky, J., Rawson, K. A., Marsh, E. J., Nathan, M. J., & Willingham, D. T. (2013). Improving students' learning with effective learning techniques. *Psychological Science in the Public Interest, 14*(1), 4–58.
- Glenberg, A. M. (1979). Component-levels theory of the effects of spacing of repetitions on recall and recognition. *Memory & Cognition, 7*(2), 95–112.
- Roediger, H. L., & Karpicke, J. D. (2006). Test-enhanced learning: Taking memory tests improves long-term retention. *Psychological Science, 17*(3), 249–255.
- Rogers, T. B., Kuiper, N. A., & Kirker, W. S. (1977). Self-reference and the encoding of personal information. *Journal of Personality and Social Psychology, 35*(9), 677–688.
- Rohrer, D., & Taylor, K. (2007). The shuffling of mathematics problems improves learning. *Instructional Science, 35*(6), 481–498.
- Slamecka, N. J., & Graf, P. (1978). The generation effect: Delineation of a phenomenon. *Journal of Experimental Psychology: Human Learning and Memory, 4*(6), 592–604.
- Tinkham, T. (1993). The effect of semantic clustering on the learning of second language vocabulary. *System, 21*(3), 371–380.
- Webb, S. (2009). The effects of receptive and productive learning of word pairs on vocabulary knowledge. *RELC Journal, 40*(3), 360–376.
- Woźniak, P. (1999). *Effective learning: Twenty rules of formulating knowledge.* SuperMemo.
- Ye, J., Su, J., & Cao, Y. (2022). A stochastic shortest path algorithm for optimizing spaced repetition scheduling. *Proceedings of the 28th ACM SIGKDD Conference*, 4381–4390.
