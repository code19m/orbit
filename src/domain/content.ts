import * as v from 'valibot';
import { ITEM_KINDS, LEVELS, LIMITS } from './model';

/**
 * Card content per item kind (learning-model.md §2), and the shapes of AI results.
 * AI output and learner edits are both validated here before they are stored (ADR 0013).
 * Minimums are what practice needs to work; the prompts ask for more (for example 3–5
 * examples), so a slightly short answer is still usable instead of a failed draft.
 */

/** Trimmed, non-empty text of at most `max` characters. */
const text = (max: number) => v.pipe(v.string(), v.trim(), v.nonEmpty(), v.maxLength(max));

const list = <T extends v.GenericSchema>(item: T, min: number, max: number) =>
  v.pipe(v.array(item), v.minLength(min), v.maxLength(max));

/** ISO 639 language code, for example "uz" or "ru". */
export const LanguageCodeSchema = v.pipe(v.string(), v.regex(/^[a-z]{2,3}$/));
export type LanguageCode = v.InferOutput<typeof LanguageCodeSchema>;

/** The marker for the missing word in a fill-the-gap sentence. */
export const GAP = '___';

const EquivalentSchema = v.object({
  /** Closest equivalent in that language. */
  text: text(120),
  /** One line on where the meanings differ. */
  note: v.optional(text(200)),
});

const SenseSchema = v.object({
  partOfSpeech: text(30),
  /** Simple English definition. */
  definition: text(300),
  translations: v.pipe(
    v.record(LanguageCodeSchema, EquivalentSchema),
    v.maxEntries(LIMITS.translationLanguages),
  ),
});

const GapSchema = v.object({
  sentence: v.pipe(
    text(300),
    v.check((sentence) => sentence.split(GAP).length === 2, `The sentence needs one ${GAP} gap.`),
  ),
  answer: text(120),
  /** Other answers that are also correct, for example a different tense. */
  alternatives: list(text(120), 0, 5),
});

const RelatedSchema = v.object({
  term: text(120),
  note: v.optional(text(200)),
});

const notes = v.optional(text(4000));

export const VocabContentSchema = v.object({
  term: text(120),
  ipa: v.object({ us: text(80), uk: text(80) }),
  /** For example "formal" or "informal"; absent when neutral. */
  register: v.optional(text(40)),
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
  translations: v.pipe(
    v.record(LanguageCodeSchema, text(400)),
    v.maxEntries(LIMITS.translationLanguages),
  ),
  prompts: list(PracticePromptSchema, 1, 10),
  notes,
});
export type GrammarContent = v.InferOutput<typeof GrammarContentSchema>;

export const QuestionContentSchema = v.object({
  question: text(500),
  /** A one or two sentence answer. */
  summary: text(600),
  keyPoints: list(text(400), 1, 8),
  example: v.optional(v.object({ text: text(2000), code: v.boolean() })),
  notes,
});
export type QuestionContent = v.InferOutput<typeof QuestionContentSchema>;

export const CONTENT_SCHEMAS = {
  vocab: VocabContentSchema,
  grammar: GrammarContentSchema,
  question: QuestionContentSchema,
} as const;

export type Content = VocabContent | GrammarContent | QuestionContent;

const level = v.picklist(LEVELS);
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
    split: v.optional(list(text(500), 2, 6)),
  }),
]);
export type Proposal = v.InferOutput<typeof ProposalSchema>;

export const ItemKindSchema = v.picklist(ITEM_KINDS);

/** Result of the AI check of a "use it in a sentence" answer. */
export const SentenceCheckSchema = v.object({
  verdict: v.picklist(['correct', 'minor', 'wrong']),
  corrected: v.optional(text(500)),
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
