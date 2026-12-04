import { describe, expect, it } from 'vitest';
import { CONTENT_SCHEMAS, SentenceCheckSchema } from '~/domain/content';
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

const proposal = (kind: (typeof ITEM_KINDS)[number] | null, languages: string[] = []) =>
  proposalJsonSchema(kind, languages) as Schema;

describe('JSON schemas for Gemini', () => {
  it('use only supported keywords', () => {
    const schemas = [
      proposal(null, ['uz', 'ru']),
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
    expect(schema.required).toEqual(['kind', 'level', 'topics']);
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
});
