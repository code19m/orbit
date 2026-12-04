import * as v from 'valibot';
import { ITEM_KINDS, LEVELS, LIMITS } from './model';

/**
 * Card content per item kind (learning-model.md §2), and the shapes of AI results.
 * AI output and learner edits are both validated here before they are stored (ADR 0013).
 *
 * The schemas are tolerant where models are often a little off, so a usable answer is kept
 * instead of failing the draft: empty or null optional fields count as absent, lists keep
 * their valid items up to the maximum, and codes and levels are matched in any case.
 * Minimums are what practice needs; the prompts ask for more (for example 3–5 examples).
 */

/** Trimmed, non-empty text of at most `max` characters. */
const text = (max: number) => v.pipe(v.string(), v.trim(), v.nonEmpty(), v.maxLength(max));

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
const list = <T extends v.GenericSchema>(item: T, min: number, max: number) =>
  v.pipe(
    v.nullish(v.array(v.unknown()), () => []),
    v.transform((items) => valid(item, items).slice(0, max)),
    v.minLength(min),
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

const EquivalentSchema = v.object({
  /** Closest equivalent in that language. */
  text: text(120),
  /** One line on where the meanings differ. */
  note: optionalText(200),
});

const SenseSchema = v.object({
  partOfSpeech: text(30),
  /** Simple English definition. */
  definition: text(300),
  translations: byLanguage(EquivalentSchema),
});

const GapSchema = v.object({
  sentence: v.pipe(
    v.string(),
    // Models write the gap with any number of underscores; store exactly one marker.
    v.transform((sentence) => sentence.replace(/_{2,}/g, GAP)),
    text(300),
    v.check((sentence) => sentence.split(GAP).length === 2, `The sentence needs one ${GAP} gap.`),
  ),
  answer: text(120),
  /** Other answers that are also correct, for example a different tense. */
  alternatives: list(text(120), 0, 5),
});

const RelatedSchema = v.object({
  term: text(120),
  note: optionalText(200),
});

const notes = optionalText(4000);

export const VocabContentSchema = v.object({
  term: text(120),
  ipa: v.object({ us: text(80), uk: text(80) }),
  /** For example "formal" or "informal"; absent when neutral. */
  register: optionalText(40),
  senses: list(SenseSchema, 1, 2),
  examples: list(text(300), 1, 8),
  gaps: list(GapSchema, 1, 10),
  /** Word family and set phrases, each a candidate for "Learn this too". */
  family: list(RelatedSchema, 0, 12),
  /** Typical mistakes and look-alikes. */
  mistakes: list(text(300), 0, 5),
  notes,
});
export type VocabContent = v.InferOutput<typeof VocabContentSchema>;
export type Gap = v.InferOutput<typeof GapSchema>;

const PracticePromptSchema = v.object({
  prompt: text(300),
  answer: text(300),
  explanation: text(400),
});
export type PracticePrompt = v.InferOutput<typeof PracticePromptSchema>;

export const GrammarContentSchema = v.object({
  title: text(120),
  /** The rule in plain words. */
  rule: text(800),
  pattern: text(200),
  examples: list(text(300), 1, 8),
  mistakes: list(text(300), 0, 5),
  /** How each translation language expresses the same idea. */
  translations: byLanguage(text(400)),
  prompts: list(PracticePromptSchema, 1, 10),
  notes,
});
export type GrammarContent = v.InferOutput<typeof GrammarContentSchema>;

export const QuestionContentSchema = v.object({
  question: text(500),
  /** A one or two sentence answer. */
  summary: text(600),
  keyPoints: list(text(400), 1, 8),
  example: v.pipe(
    v.nullish(v.object({ text: text(2000), code: v.optional(v.boolean(), false) })),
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
const topics = list(text(LIMITS.topicName), 0, 3);

/** The AI's draft: the detected kind, its content, a suggested level and topics. */
export const ProposalSchema = v.variant('kind', [
  v.object({ kind: v.literal('vocab'), content: VocabContentSchema, level, topics }),
  v.object({ kind: v.literal('grammar'), content: GrammarContentSchema, level, topics }),
  v.object({
    kind: v.literal('question'),
    content: QuestionContentSchema,
    level,
    topics,
    /** Set when the question asks several things: one question per part. */
    split: v.pipe(
      list(text(500), 0, 6),
      v.transform((parts) => (parts.length >= 2 ? parts : undefined)),
    ),
  }),
]);
export type Proposal = v.InferOutput<typeof ProposalSchema>;

export const ItemKindSchema = v.picklist(ITEM_KINDS);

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
