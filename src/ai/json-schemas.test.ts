import * as v from 'valibot';
import { describe, expect, it } from 'vitest';
import { CONTENT_SCHEMAS, ProposalSchema, SentenceCheckSchema } from '~/domain/content';
import { ITEM_KINDS } from '~/domain/model';
import {
  ANSWER_JSON_SCHEMA,
  proposalJsonSchema,
  SENTENCE_CHECK_JSON_SCHEMA,
  TRANSCRIPT_JSON_SCHEMA,
} from './json-schemas';

type Schema = { properties?: Record<string, Schema>; required?: string[]; items?: Schema } & Record<
  string,
  unknown
>;

/** The JSON Schema keywords these schemas may use; Gemini supports only a subset. */
const KEYWORDS = new Set([
  'type',
  'properties',
  'required',
  'items',
  'minItems',
  'maxItems',
  'enum',
  'description',
]);

function keywords(schema: Schema, found = new Set<string>()): Set<string> {
  for (const key of Object.keys(schema)) found.add(key);
  for (const child of Object.values(schema.properties ?? {})) keywords(child, found);
  if (schema.items) keywords(schema.items, found);
  return found;
}

/**
 * The smallest answer the schema allows: only required properties, the fewest list items, the
 * first enum value, and a filler for every text (gap sentences get their gap).
 */
function smallest(schema: Schema, key = ''): unknown {
  if (Array.isArray(schema.enum)) return schema.enum[0];
  switch (schema.type) {
    case 'object':
      return Object.fromEntries(
        (schema.required ?? []).map((name) => [
          name,
          smallest(schema.properties?.[name] ?? {}, name),
        ]),
      );
    case 'array':
      return Array.from({ length: Number(schema.minItems ?? 0) }, () =>
        smallest(schema.items ?? {}),
      );
    case 'boolean':
      return false;
    default:
      return key === 'sentence' ? 'It is ___ here.' : 'x';
  }
}

const proposal = (
  kind: (typeof ITEM_KINDS)[number] | null,
  languages: string[] = [],
  topics: string[] = [],
) => proposalJsonSchema(kind, languages, topics) as Schema;

describe('JSON schemas for Gemini', () => {
  it('use only supported keywords', () => {
    const schemas = [
      proposal(null, ['uz', 'ru'], ['English']),
      SENTENCE_CHECK_JSON_SCHEMA,
      ANSWER_JSON_SCHEMA,
      TRANSCRIPT_JSON_SCHEMA,
    ];
    for (const schema of schemas) {
      expect([...keywords(schema as Schema)].filter((key) => !KEYWORDS.has(key))).toEqual([]);
    }
  });

  it.each(ITEM_KINDS)('ask for the %s fields the domain stores, by the same names', (kind) => {
    const content = proposal(kind, ['uz']).properties?.[kind]?.properties ?? {};

    expect(Object.keys(content).sort()).toEqual(Object.keys(CONTENT_SCHEMAS[kind].entries).sort());
  });

  it('ask for the sentence check fields the domain reads', () => {
    expect(Object.keys((SENTENCE_CHECK_JSON_SCHEMA as Schema).properties ?? {}).sort()).toEqual(
      Object.keys(SentenceCheckSchema.entries).sort(),
    );
  });

  it('let the model choose the kind and fill only that content', () => {
    const schema = proposal(null);

    expect(schema.properties?.kind?.enum).toEqual([...ITEM_KINDS]);
    expect(schema.required).toEqual(['kind', 'level']);
  });

  it('let a question choose topics from the list and no other; nothing else has topics', () => {
    const list = ['English', 'Databases'];
    const topics = (kind: Parameters<typeof proposal>[0], names = list) =>
      proposal(kind, [], names).properties?.topics;

    for (const kind of ['question', null] as const) {
      expect(topics(kind)).toMatchObject({ minItems: 0, maxItems: 3, items: { enum: list } });
      // An empty list of choices would be refused.
      expect(topics(kind, [])).toBeUndefined();
    }
    expect(topics('vocab')).toBeUndefined();
    expect(topics('grammar')).toBeUndefined();
  });

  it('require the content of a kind the learner chose, and offer no other', () => {
    const schema = proposal('grammar');

    expect(schema.properties?.kind?.enum).toEqual(['grammar']);
    expect(schema.required).toContain('grammar');
    expect(schema.properties).not.toHaveProperty('vocab');
  });

  it('ask for one translation per language, and none without languages', () => {
    const sense = (languages: string[]) =>
      proposal('vocab', languages).properties?.vocab?.properties?.senses?.items;

    expect(sense(['uz', 'ru'])?.properties?.translations?.required).toEqual(['uz', 'ru']);
    expect(sense([])?.properties).not.toHaveProperty('translations');
  });

  it.each(ITEM_KINDS)(
    'are at least as strict as the domain: the smallest %s answer they allow is accepted',
    (kind) => {
      const answer = smallest(proposal(kind, ['uz'])) as Record<string, unknown>;

      const parsed = v.safeParse(ProposalSchema, { ...answer, content: answer[kind] });

      expect(parsed.issues?.map((issue) => v.getDotPath(issue))).toBeUndefined();
    },
  );
});
