import { GAP, type LanguageCode, LIST_LIMITS } from '~/domain/content';
import { ITEM_KINDS, type ItemKind, LEVELS } from '~/domain/model';

/**
 * JSON Schemas for Gemini's structured output (`responseJsonSchema`). They ask for the shapes in
 * domain/content.ts, which validates every answer again; the counts here are what we want, and
 * the domain's limits are what we accept. Only plain JSON Schema keywords are used.
 */

type JsonSchema = Record<string, unknown>;

const string = (description?: string): JsonSchema =>
  description ? { type: 'string', description } : { type: 'string' };

const array = (items: JsonSchema, min: number, max: number, description?: string): JsonSchema => ({
  type: 'array',
  items,
  minItems: min,
  maxItems: max,
  ...(description ? { description } : {}),
});

const object = (properties: Record<string, JsonSchema>, optional: string[] = []): JsonSchema => ({
  type: 'object',
  properties,
  required: Object.keys(properties).filter((key) => !optional.includes(key)),
});

/** One property per translation language, or none when the learner has no languages. */
function byLanguage(
  languages: readonly LanguageCode[],
  value: JsonSchema,
): Record<string, JsonSchema> {
  if (languages.length === 0) return {};
  const properties = Object.fromEntries(languages.map((code) => [code, value]));
  return { translations: object(properties) };
}

function vocab(languages: readonly LanguageCode[]): JsonSchema {
  const equivalent = object(
    {
      text: string('The closest equivalent, not a list of synonyms.'),
      note: string('One short line on where the meanings differ. Empty when they match.'),
    },
    ['note'],
  );
  const sense = object({
    partOfSpeech: string('For example "verb", "noun", "phrasal verb", "idiom".'),
    definition: string('A simple English definition, B1 level.'),
    ...byLanguage(languages, equivalent),
  });
  return object(
    {
      term: string('The word or phrase in its base form.'),
      ipa: object({
        us: string('American IPA between slashes.'),
        uk: string('British IPA between slashes.'),
      }),
      register: string(
        '"formal", "informal", "literary", "technical" and so on. Empty when neutral.',
      ),
      senses: array(sense, 1, 2, 'The main sense first. A second only if it is common.'),
      examples: array(string('A natural sentence that uses the term.'), 3, 5),
      gaps: array(
        object({
          sentence: string(`A new sentence with the term replaced by ${GAP}.`),
          answer: string('The words that fill the gap, as they appear in the sentence.'),
          alternatives: array(string(), 0, 3, 'Other answers that are also correct.'),
        }),
        3,
        5,
      ),
      family: array(
        object({ term: string(), note: string('A few words on how it relates.') }, ['note']),
        0,
        8,
        'Word family members and set phrases worth learning separately.',
      ),
      mistakes: array(string('A common mistake or look-alike, and the right form.'), 0, 3),
      notes: string('Anything else useful, briefly. Empty when there is nothing to add.'),
    },
    ['register', 'notes'],
  );
}

function grammar(languages: readonly LanguageCode[]): JsonSchema {
  return object(
    {
      title: string('A short name for the rule, such as "Present perfect with since and for".'),
      rule: string('The rule in plain words, in two to four sentences.'),
      pattern: string('The pattern, such as "have/has + past participle".'),
      examples: array(string(), 3, 5),
      mistakes: array(string('A typical mistake and its correction.'), 0, 3),
      ...byLanguage(languages, string('How this language expresses the same idea, briefly.')),
      prompts: array(
        object({
          prompt: string('A short task, such as a sentence to complete or transform.'),
          answer: string(),
          explanation: string('One sentence on why.'),
        }),
        3,
        6,
      ),
      notes: string('Anything else useful, briefly. Empty when there is nothing to add.'),
    },
    ['notes'],
  );
}

function question(): JsonSchema {
  return object(
    {
      question: string('The question, clear and self-contained.'),
      summary: string('The answer in one or two sentences.'),
      keyPoints: array(string('One point a complete answer must include.'), 2, 6),
      example: object(
        { text: string('A short example or snippet.'), code: { type: 'boolean' } },
        [],
      ),
      notes: string('Anything else useful, briefly. Empty when there is nothing to add.'),
    },
    ['example', 'notes'],
  );
}

const CONTENT: Record<ItemKind, (languages: readonly LanguageCode[]) => JsonSchema> = {
  vocab,
  grammar,
  question: () => question(),
};

/** What only a question has. `topics` are the names it may choose from; none, and it has none. */
function questionOnly(topics: readonly string[]): Record<string, JsonSchema> {
  const { suggestedTopics, split } = LIST_LIMITS;
  return {
    ...(topics.length > 0 && {
      topics: array(
        { type: 'string', enum: [...topics] },
        suggestedTopics.min,
        suggestedTopics.max,
        'Only for a question: the topics from the list that clearly fit it.',
      ),
    }),
    split: array(
      string(),
      split.min,
      split.max,
      'Only for a question that asks several things: one question per part.',
    ),
  };
}

/**
 * The draft: the kind, and the content for that kind under a property of the same name.
 * With a known kind only that content is offered; otherwise all three, and the model fills one.
 */
export function proposalJsonSchema(
  kind: ItemKind | null,
  languages: readonly LanguageCode[],
  topics: readonly string[] = [],
): JsonSchema {
  const kinds = kind ? [kind] : [...ITEM_KINDS];
  const contents = Object.fromEntries(kinds.map((option) => [option, CONTENT[option](languages)]));
  const extras = kinds.includes('question') ? questionOnly(topics) : {};
  return object(
    {
      kind: { type: 'string', enum: kinds },
      ...contents,
      level: { type: 'string', enum: [...LEVELS] },
      ...extras,
    },
    [...(kind ? [] : kinds), ...Object.keys(extras)],
  );
}

export const SENTENCE_CHECK_JSON_SCHEMA: JsonSchema = object(
  {
    verdict: { type: 'string', enum: ['correct', 'minor', 'wrong'] },
    corrected: string('The sentence with every error fixed. Empty when it is correct.'),
    explanation: string('One or two short sentences for the learner.'),
  },
  ['corrected'],
);

export const ANSWER_JSON_SCHEMA: JsonSchema = object({ answer: string() });

export const TRANSCRIPT_JSON_SCHEMA: JsonSchema = object({
  text: string('Exactly what was said. Empty when nothing was said.'),
});
