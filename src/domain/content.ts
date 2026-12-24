import * as v from 'valibot';
import { LEVELS, LIMITS } from './model';

/**
 * Card content per item kind (learning-model.md §2), and the shapes of AI results.
 * AI output and learner edits are both validated here before they are stored (ADR 0013).
 *
 * The schemas are tolerant where models are often a little off, so a usable answer is kept
 * instead of failing the draft: empty or null optional fields count as absent, lists keep
 * their valid items up to the maximum, and codes and levels are matched in any case.
 * Minimums are what practice needs; the prompts ask for more (for example 3–5 examples).
 */

/**
 * Lengths of card text, in characters, shared by the schemas below and the card editor.
 * Several fields share a limit: every sentence (an example, a mistake, a gap sentence) is 300.
 */
export const TEXT_LIMITS = {
  term: 120,
  ipa: 80,
  register: 40,
  partOfSpeech: 30,
  definition: 300,
  equivalent: 120,
  equivalentNote: 200,
  sentence: 300,
  gapAnswer: 120,
  relatedNote: 200,
  notes: 4000,
  title: 120,
  rule: 800,
  pattern: 200,
  grammarTranslation: 400,
  prompt: 300,
  promptAnswer: 300,
  explanation: 400,
  question: 500,
  summary: 600,
  keyPoint: 400,
  example: 2000,
} as const;

/** How many entries each list of card content holds. */
export const LIST_LIMITS = {
  senses: { min: 1, max: 2 },
  examples: { min: 1, max: 8 },
  gaps: { min: 1, max: 10 },
  alternatives: { min: 0, max: 5 },
  family: { min: 0, max: 12 },
  mistakes: { min: 0, max: 5 },
  prompts: { min: 1, max: 10 },
  keyPoints: { min: 1, max: 8 },
  split: { min: 0, max: 6 },
  suggestedTopics: { min: 0, max: 3 },
} as const;

const MAX = TEXT_LIMITS;
const SIZE = LIST_LIMITS;

/** Trimmed, non-empty text of at most `max` characters. */
const text = (max: number) => v.pipe(v.string(), v.trim(), v.nonEmpty(), v.maxLength(max));

/** Trimmed text of at most `max` characters, which may be empty. */
const emptyOrText = (max: number) => v.pipe(v.string(), v.trim(), v.maxLength(max));

/** Optional text. Empty text and null count as absent. */
const optionalText = (max: number) =>
  v.pipe(
    v.nullish(v.string()),
    v.transform((value) => value?.trim() || undefined),
    v.optional(v.pipe(v.string(), v.maxLength(max))),
  );

/** Keeps the values that pass `schema` and drops the rest. */
function valid<T extends v.GenericSchema>(schema: T, values: readonly unknown[]) {
  return values.flatMap((value) => {
    const result = v.safeParse(schema, value);
    return result.success ? [result.output as v.InferOutput<T>] : [];
  });
}

/**
 * A list of the valid items, cut to `max`. A missing list is empty. It fails only when fewer
 * than `min` valid items are left, so one bad example costs that example, not the draft.
 */
const list = <S extends v.GenericSchema>(item: S, size: { min: number; max: number }) =>
  v.pipe(
    v.nullish(v.array(v.unknown()), () => []),
    v.transform((items) => valid(item, items).slice(0, size.max)),
    v.minLength(size.min),
  );

/** ISO 639 language code, for example "uz" or "ru". */
export const LanguageCodeSchema = v.pipe(
  v.string(),
  v.trim(),
  v.toLowerCase(),
  v.regex(/^[a-z]{2,3}$/),
);
export type LanguageCode = v.InferOutput<typeof LanguageCodeSchema>;

/** Values keyed by language code; invalid entries are dropped and at most three are kept. */
const byLanguage = <T extends v.GenericSchema>(value: T) =>
  v.pipe(
    v.nullish(v.record(v.string(), v.unknown()), () => ({})),
    v.transform((entries) => {
      const result: Record<LanguageCode, v.InferOutput<T>> = {};
      for (const [key, raw] of Object.entries(entries)) {
        const code = v.safeParse(LanguageCodeSchema, key);
        const parsed = v.safeParse(value, raw);
        if (!code.success || !parsed.success) continue;
        if (Object.keys(result).length === LIMITS.translationLanguages) break;
        result[code.output] = parsed.output as v.InferOutput<T>;
      }
      return result;
    }),
  );

/** The marker for the missing word in a fill-the-gap sentence. */
export const GAP = '___';

/**
 * A gap sentence with its gap written as one {@link GAP} marker: models and learners write the
 * gap with any number of underscores.
 */
export const markGap = (sentence: string) => sentence.replace(/_{2,}/g, GAP);

/** True when the sentence, gap marked, has exactly one gap. */
export const hasOneGap = (sentence: string) => markGap(sentence).split(GAP).length === 2;

const EquivalentSchema = v.object({
  /** Closest equivalent in that language. */
  text: text(MAX.equivalent),
  /** One line on where the meanings differ. */
  note: optionalText(MAX.equivalentNote),
});

const SenseSchema = v.object({
  partOfSpeech: text(MAX.partOfSpeech),
  /** Simple English definition. */
  definition: text(MAX.definition),
  translations: byLanguage(EquivalentSchema),
});

const GapSchema = v.object({
  sentence: v.pipe(
    v.string(),
    v.transform(markGap),
    text(MAX.sentence),
    v.check(hasOneGap, `The sentence needs one ${GAP} gap.`),
  ),
  answer: text(MAX.gapAnswer),
  /** Other answers that are also correct, for example a different tense. */
  alternatives: list(text(MAX.gapAnswer), SIZE.alternatives),
});

const RelatedSchema = v.object({
  term: text(MAX.term),
  note: optionalText(MAX.relatedNote),
});

const notes = optionalText(MAX.notes);

export const VocabContentSchema = v.object({
  term: text(MAX.term),
  /** Empty when not known, such as on a card the learner wrote: the card then shows none. */
  ipa: v.object({ us: emptyOrText(MAX.ipa), uk: emptyOrText(MAX.ipa) }),
  /** For example "formal" or "informal"; absent when neutral. */
  register: optionalText(MAX.register),
  senses: list(SenseSchema, SIZE.senses),
  examples: list(text(MAX.sentence), SIZE.examples),
  gaps: list(GapSchema, SIZE.gaps),
  /** Word family and set phrases, each a candidate for "Learn this too". */
  family: list(RelatedSchema, SIZE.family),
  /** Typical mistakes and look-alikes. */
  mistakes: list(text(MAX.sentence), SIZE.mistakes),
  notes,
});
export type VocabContent = v.InferOutput<typeof VocabContentSchema>;
export type Gap = v.InferOutput<typeof GapSchema>;

const PracticePromptSchema = v.object({
  prompt: text(MAX.prompt),
  answer: text(MAX.promptAnswer),
  explanation: text(MAX.explanation),
});
export type PracticePrompt = v.InferOutput<typeof PracticePromptSchema>;

export const GrammarContentSchema = v.object({
  title: text(MAX.title),
  /** The rule in plain words. */
  rule: text(MAX.rule),
  pattern: text(MAX.pattern),
  examples: list(text(MAX.sentence), SIZE.examples),
  mistakes: list(text(MAX.sentence), SIZE.mistakes),
  /** How each translation language expresses the same idea. */
  translations: byLanguage(text(MAX.grammarTranslation)),
  prompts: list(PracticePromptSchema, SIZE.prompts),
  notes,
});
export type GrammarContent = v.InferOutput<typeof GrammarContentSchema>;

export const QuestionContentSchema = v.object({
  question: text(MAX.question),
  /** A one or two sentence answer. */
  summary: text(MAX.summary),
  keyPoints: list(text(MAX.keyPoint), SIZE.keyPoints),
  example: v.pipe(
    v.nullish(v.object({ text: text(MAX.example), code: v.optional(v.boolean(), false) })),
    v.transform((example) => example ?? undefined),
  ),
  notes,
});
export type QuestionContent = v.InferOutput<typeof QuestionContentSchema>;

export const CONTENT_SCHEMAS = {
  vocab: VocabContentSchema,
  grammar: GrammarContentSchema,
  question: QuestionContentSchema,
} as const;

export type Content = VocabContent | GrammarContent | QuestionContent;

const level = v.pipe(v.string(), v.trim(), v.toLowerCase(), v.picklist(LEVELS));

/** The AI's draft: the detected kind, its content and a suggested level. */
export const ProposalSchema = v.variant('kind', [
  v.object({ kind: v.literal('vocab'), content: VocabContentSchema, level }),
  v.object({ kind: v.literal('grammar'), content: GrammarContentSchema, level }),
  v.object({
    kind: v.literal('question'),
    content: QuestionContentSchema,
    level,
    /**
     * Names of topics from the learner's list. The list may have changed since, so the Inbox
     * looks each one up. Words and grammar are always English, so they have none here.
     */
    topics: list(text(LIMITS.topicName), SIZE.suggestedTopics),
    /** Set when the question asks several things: one question per part. */
    split: v.pipe(
      list(text(MAX.question), SIZE.split),
      v.transform((parts) => (parts.length >= 2 ? parts : undefined)),
    ),
  }),
]);
export type Proposal = v.InferOutput<typeof ProposalSchema>;

/** Result of the AI check of a "use it in a sentence" answer. */
export const SentenceCheckSchema = v.object({
  verdict: v.pipe(v.string(), v.trim(), v.toLowerCase(), v.picklist(['correct', 'minor', 'wrong'])),
  corrected: optionalText(500),
  explanation: text(600),
});
export type SentenceCheck = v.InferOutput<typeof SentenceCheckSchema>;

/** A voice clip as text. It may be empty when nothing was heard. */
export const TranscriptSchema = v.object({
  text: v.pipe(v.string(), v.trim(), v.maxLength(LIMITS.itemText)),
});

/** A free-text answer to a question about a card. */
export const AnswerSchema = v.object({ answer: text(4000) });

/** Validates unknown data; returns the typed value or null. */
export function parseOrNull<T extends v.GenericSchema>(
  schema: T,
  input: unknown,
): v.InferOutput<T> | null {
  const result = v.safeParse(schema, input);
  return result.success ? result.output : null;
}
