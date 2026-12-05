import { describe, expect, it } from 'vitest';
import type { Item } from '~/data/schemas';
import type { Proposal } from '~/domain/content';
import { NEW_DRAFT } from '~/domain/draft';
import { NOW } from '~/test/cards';
import { GRAMMAR, QUESTION, VOCAB } from '~/test/content';
import { chosenFilters, type Filters, isFiltered, matcher, readFilters } from './filters';

const ALL: Filters = {
  q: '',
  kind: undefined,
  level: undefined,
  topic: undefined,
  state: 'active',
};

function item(change: Partial<Item>): Item {
  return {
    id: 'i',
    kind: 'vocab',
    lang: 'en',
    text: 'captured text',
    source: 'text',
    context: {},
    topicIds: [],
    status: 'active',
    draft: NEW_DRAFT,
    content: VOCAB,
    contentVersion: 1,
    level: 'master',
    parentId: null,
    siblingKey: 'i',
    createdAt: NOW,
    updatedAt: NOW,
    approvedAt: NOW,
    ...change,
  } as Item;
}

const matches = (filters: Partial<Filters>, each: Item) => matcher({ ...ALL, ...filters })(each);

describe('readFilters', () => {
  it('reads the filters from the address, and ignores values that mean nothing', () => {
    expect(readFilters({})).toEqual(ALL);
    const all = {
      q: 'regard',
      kind: 'grammar',
      level: 'recognize',
      topic: 't1',
      state: 'archived',
    };
    expect(readFilters(all)).toEqual(all);
    expect(readFilters({ kind: 'poem', level: 'expert', topic: '', state: 'deleted' })).toEqual(
      ALL,
    );
    expect(readFilters({ q: ['first', 'second'] }).q).toBe('first');
  });

  it('knows when only some of a state’s items show', () => {
    expect(isFiltered(ALL)).toBe(false);
    expect(isFiltered({ ...ALL, state: 'archived' })).toBe(false);
    expect(isFiltered({ ...ALL, q: '  ' })).toBe(false);
    expect(isFiltered({ ...ALL, q: 'a' })).toBe(true);
    expect(isFiltered({ ...ALL, kind: 'vocab' })).toBe(true);
    expect(isFiltered({ ...ALL, level: 'master' })).toBe(true);
    expect(isFiltered({ ...ALL, topic: 't1' })).toBe(true);
  });

  it('counts the filters set away from their default, not the search', () => {
    expect(chosenFilters({ ...ALL, q: 'a' })).toBe(0);
    expect(chosenFilters({ ...ALL, kind: 'vocab', state: 'archived' })).toBe(2);
    expect(chosenFilters({ ...ALL, level: 'master', topic: 't1' })).toBe(2);
  });
});

describe('matcher', () => {
  it('finds words in the term, meanings, translations and the capture', () => {
    const word = item({});
    expect(matches({ q: 'METICULOUS' }, word)).toBe(true);
    expect(matches({ q: 'small detail' }, word)).toBe(true);
    expect(matches({ q: 'дотошный' }, word)).toBe(true);
    expect(matches({ q: 'sinchkov' }, word)).toBe(true);
    expect(matches({ q: 'captured' }, word)).toBe(true);
    // Every word must be found.
    expect(matches({ q: 'careful zebra' }, word)).toBe(false);
  });

  it('compares without accents, and with any apostrophe', () => {
    const rule = item({ kind: 'grammar', content: GRAMMAR, text: 'Café rules' });
    expect(matches({ q: 'cafe' }, rule)).toBe(true);
    expect(matches({ q: 'CAFÉ' }, item({ text: 'cafe culture' }))).toBe(true);
    expect(matches({ q: 'o’tgan zamon' }, rule)).toBe(true);
    for (const apostrophe of ["'", '‘', '’', 'ʻ', 'ʼ', '`', '´', '＇']) {
      expect(matches({ q: "o'zbek" }, item({ text: `O${apostrophe}zbek tili` }))).toBe(true);
    }
  });

  it('finds a question by its summary, and an unreadable item by its capture', () => {
    const question = item({ kind: 'question', content: QUESTION });
    expect(matches({ q: 'server keeps' }, question)).toBe(true);
    expect(matches({ q: 'captured' }, item({ content: null }))).toBe(true);
    expect(matches({ q: 'meticulous' }, item({ content: null }))).toBe(false);
  });

  it('filters by kind, level and topic; a discarded item has its draft’s kind', () => {
    const proposal: Proposal = {
      kind: 'question',
      content: QUESTION,
      level: 'recognize',
      topics: [],
      split: undefined,
    };
    const discarded = item({
      kind: null,
      content: null,
      level: null,
      approvedAt: null,
      draft: { ...NEW_DRAFT, proposal },
    });
    expect(matches({ kind: 'vocab' }, item({}))).toBe(true);
    expect(matches({ kind: 'grammar' }, item({}))).toBe(false);
    expect(matches({ kind: 'question' }, discarded)).toBe(true);
    expect(matches({ level: 'master' }, item({}))).toBe(true);
    expect(matches({ level: 'recognize' }, item({}))).toBe(false);
    expect(matches({ topic: 't1' }, item({ topicIds: ['t2', 't1'] }))).toBe(true);
    expect(matches({ topic: 't1' }, item({}))).toBe(false);
  });
});
