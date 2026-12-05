import * as v from 'valibot';
import { describe, expect, it } from 'vitest';
import { GRAMMAR, QUESTION, VOCAB } from '~/test/content';
import { CONTENT_SCHEMAS, type VocabContent } from './content';
import {
  blankCard,
  type CardContent,
  changedParts,
  checkContent,
  sameContent,
  withNote,
} from './edit';

const vocab = (change: Partial<VocabContent>): CardContent => ({
  kind: 'vocab',
  content: { ...VOCAB, ...change },
});

const issuesOf = (card: CardContent, languages: readonly string[] = []) => {
  const check = checkContent(card, languages);
  return check.ok ? [] : check.issues;
};

const sense = VOCAB.senses[0] as VocabContent['senses'][number];
const gap = VOCAB.gaps[0] as VocabContent['gaps'][number];

describe('checkContent', () => {
  it.each<CardContent>([
    { kind: 'vocab', content: VOCAB },
    { kind: 'grammar', content: GRAMMAR },
    { kind: 'question', content: QUESTION },
  ])('passes a $kind card as it is, and the schemas keep all of it', (card) => {
    const check = checkContent(card);
    expect(check).toEqual({ ok: true, card });
    if (check.ok) {
      expect(v.parse(CONTENT_SCHEMAS[card.kind], check.card.content)).toEqual(card.content);
    }
  });

  it('trims text, leaves out blank rows and empty optional parts, and marks the gap once', () => {
    const blankSense = { partOfSpeech: ' ', definition: '', translations: { uz: { text: '' } } };
    const check = checkContent(
      vocab({
        term: '  meticulous ',
        register: '  ',
        senses: [
          {
            ...sense,
            translations: { ru: { text: ' дотошный ', note: ' ' }, uz: { text: '', note: '' } },
          },
          blankSense,
        ],
        examples: ['', ' She keeps meticulous notes. ', '  '],
        gaps: [
          { sentence: 'He is ____ about tests.', answer: ' meticulous ', alternatives: ['', 'x'] },
          { sentence: '', answer: ' ', alternatives: [' '] },
        ],
        family: [{ term: '', note: '' }, { term: 'meticulously ' }],
        mistakes: ['  '],
        notes: '\n',
      }),
    );

    const tidy: VocabContent = {
      term: 'meticulous',
      ipa: VOCAB.ipa,
      register: undefined,
      senses: [{ ...sense, translations: { ru: { text: 'дотошный', note: undefined } } }],
      examples: ['She keeps meticulous notes.'],
      gaps: [{ sentence: 'He is ___ about tests.', answer: 'meticulous', alternatives: ['x'] }],
      family: [{ term: 'meticulously', note: undefined }],
      mistakes: [],
      notes: undefined,
    };
    expect(check).toEqual({ ok: true, card: { kind: 'vocab', content: tidy } });
    expect(v.parse(CONTENT_SCHEMAS.vocab, tidy)).toEqual(tidy);
  });

  it('lets a word card leave its IPA empty, and the schema keeps it so', () => {
    const check = checkContent(vocab({ ipa: { us: ' ', uk: '' } }));
    const content = { ...VOCAB, ipa: { us: '', uk: '' } };
    expect(check).toEqual({ ok: true, card: { kind: 'vocab', content } });
    expect(v.parse(CONTENT_SCHEMAS.vocab, content)).toEqual(content);
  });

  it('says what to change, at the field it is about, in the order the editor shows them', () => {
    expect(
      issuesOf(
        vocab({
          term: ' ',
          ipa: { us: 'i'.repeat(81), uk: VOCAB.ipa.uk },
          register: 'r'.repeat(41),
          senses: [
            {
              partOfSpeech: '',
              definition: '',
              translations: { uz: { text: ' ', note: 'Said of people.' } },
            },
          ],
          examples: ['e'.repeat(301)],
          gaps: [
            { ...gap, sentence: 'No gap here.' },
            { ...gap, sentence: '___ and ___' },
            { ...gap, answer: '' },
            { sentence: '', answer: 'meticulous', alternatives: [] },
          ],
          family: [{ term: '', note: 'adverb' }],
        }),
      ),
    ).toEqual([
      { path: 'term', message: 'Write the word or phrase.' },
      { path: 'register', message: 'Use at most 40 characters.' },
      { path: 'ipa.us', message: 'Use at most 80 characters.' },
      {
        path: 'senses.0.partOfSpeech',
        message: 'Write the part of speech, such as noun or verb.',
      },
      { path: 'senses.0.definition', message: 'Write what it means.' },
      {
        path: 'senses.0.translations.uz.text',
        message: 'Write the translation, or clear its note.',
      },
      { path: 'examples.0', message: 'Use at most 300 characters.' },
      { path: 'family.0.term', message: 'Write the word or phrase, or clear its note.' },
      { path: 'gaps.0.sentence', message: 'Write ___ once, where the answer goes.' },
      { path: 'gaps.1.sentence', message: 'Write ___ once, where the answer goes.' },
      { path: 'gaps.2.answer', message: 'Write the answer.' },
      { path: 'gaps.3.sentence', message: 'Write the sentence.' },
    ]);
  });

  it('checks languages as the editor shows them: the learner’s first, in their order', () => {
    const noted = { text: ' ', note: 'Said of people.' };
    const translations = { uz: noted, de: noted, ru: noted, fr: { text: 'd' } };
    const why = 'Write the translation, or clear its note.';
    expect(issuesOf(vocab({ senses: [{ ...sense, translations }] }), ['ru', 'uz'])).toEqual([
      { path: 'senses.0.translations.ru.text', message: why },
      { path: 'senses.0.translations.uz.text', message: why },
      { path: 'senses.0.translations.de.text', message: why },
      // The message about the languages as a whole shows after their fields.
      { path: 'senses.0.translations', message: 'Keep at most 3 languages.' },
    ]);
  });

  it('asks for a row in a list that needs one: at its first row, or at the list', () => {
    expect(
      issuesOf(
        vocab({ senses: [], examples: ['', ' '], gaps: [{ ...gap, sentence: ' ', answer: '' }] }),
      ),
    ).toEqual([
      { path: 'senses', message: 'Write what it means.' },
      { path: 'examples.0', message: 'Write at least one example.' },
      { path: 'gaps.0.sentence', message: 'Write at least one practice sentence.' },
    ]);
  });

  it('keeps lists and languages within their limits', () => {
    const languages = {
      uz: { text: 'a' },
      ru: { text: 'b' },
      de: { text: 'c' },
      fr: { text: 'd' },
    };
    expect(
      issuesOf(
        vocab({
          senses: [{ ...sense, translations: languages }],
          examples: Array.from({ length: 9 }, (_, index) => `Example ${index}.`),
        }),
      ),
    ).toEqual([
      { path: 'senses.0.translations', message: 'Keep at most 3 languages.' },
      { path: 'examples', message: 'Keep at most 8 examples.' },
    ]);
  });

  it('checks a grammar card, and leaves out a language left blank', () => {
    const card: CardContent = {
      kind: 'grammar',
      content: {
        ...GRAMMAR,
        title: '',
        rule: ' ',
        pattern: '',
        translations: { uz: ' ', ru: ' Третье условное. ' },
        prompts: [{ prompt: 'If she ___ (study)…', answer: '', explanation: '' }],
      },
    };
    expect(issuesOf(card)).toEqual([
      { path: 'title', message: 'Write the title.' },
      { path: 'rule', message: 'Write the rule.' },
      { path: 'pattern', message: 'Write the pattern.' },
      { path: 'prompts.0.answer', message: 'Write the answer.' },
      { path: 'prompts.0.explanation', message: 'Write why the answer is right.' },
    ]);

    const blankPrompt = { prompt: '', answer: ' ', explanation: '' };
    expect(issuesOf({ kind: 'grammar', content: { ...GRAMMAR, prompts: [blankPrompt] } })).toEqual([
      { path: 'prompts.0.prompt', message: 'Write at least one practice prompt.' },
    ]);
    const tidy = checkContent({
      kind: 'grammar',
      content: { ...GRAMMAR, translations: { uz: ' ', ru: ' Третье условное. ' } },
    });
    expect(tidy.ok && tidy.card.content).toMatchObject({
      translations: { ru: 'Третье условное.' },
    });
  });

  it('checks a question, whose example is left out when its text is blank', () => {
    expect(
      issuesOf({
        kind: 'question',
        content: {
          question: '',
          summary: ' ',
          keyPoints: [' '],
          example: { text: 'x'.repeat(2001), code: true },
        },
      }),
    ).toEqual([
      { path: 'question', message: 'Write the question.' },
      { path: 'summary', message: 'Write a short answer.' },
      { path: 'keyPoints.0', message: 'Write at least one key point.' },
      { path: 'example.text', message: 'Use at most 2000 characters.' },
    ]);

    const blankExample = checkContent({
      kind: 'question',
      content: { ...QUESTION, example: { text: ' \n', code: true } },
    });
    expect(blankExample.ok && blankExample.card.content).toMatchObject({ example: undefined });
    const noExample = checkContent({
      kind: 'question',
      content: { ...QUESTION, example: undefined },
    });
    expect(noExample.ok).toBe(true);
  });
});

describe('changedParts', () => {
  it('marks new and changed parts and entries, but not an entry that only moved', () => {
    const before = vocab({ examples: ['First.', 'Second.'], register: 'formal' });
    const after = vocab({
      term: 'meticulously',
      ipa: { ...VOCAB.ipa, uk: '/məˈtɪkjʊləsli/' },
      register: undefined,
      examples: ['A new one.', 'Second.', 'First.'],
      notes: 'Added.',
    });
    expect(changedParts(before, after)).toEqual(new Set(['term', 'ipa', 'examples.0', 'notes']));
  });

  it('compares content however its keys were ordered', () => {
    const reordered = {
      ...sense,
      translations: { uz: sense.translations.uz, ru: sense.translations.ru },
    } as VocabContent['senses'][number];
    const after = vocab({ senses: [reordered] });
    expect(changedParts(vocab({}), after)).toEqual(new Set());
    expect(sameContent(vocab({}), after)).toBe(true);
  });

  it('marks every part of a card of another kind', () => {
    const question: CardContent = { kind: 'question', content: QUESTION };
    expect(changedParts(question, vocab({}))).toEqual(
      new Set([
        'term',
        'ipa',
        'register',
        'senses.0',
        'examples.0',
        'gaps',
        'family.0',
        'mistakes.0',
      ]),
    );
    expect(sameContent(question, vocab({}))).toBe(false);
    expect(sameContent(vocab({}), vocab({ notes: 'More.' }))).toBe(false);
  });
});

describe('blankCard', () => {
  const pathsToFill = (card: CardContent) => issuesOf(card).map((issue) => issue.path);

  it('starts each kind with the captured text in place and a field for every part it needs', () => {
    expect(blankCard('vocab', 'meticulous').content).toMatchObject({ term: 'meticulous' });
    expect(pathsToFill(blankCard('vocab', 'meticulous'))).toEqual([
      'senses.0.definition',
      'examples.0',
      'gaps.0.sentence',
    ]);
    expect(blankCard('grammar', 'used to').content).toMatchObject({ title: 'used to' });
    expect(pathsToFill(blankCard('grammar', 'used to'))).toEqual([
      'rule',
      'pattern',
      'examples.0',
      'prompts.0.prompt',
    ]);
    expect(blankCard('question', 'Why?').content).toMatchObject({ question: 'Why?' });
    expect(pathsToFill(blankCard('question', 'Why?'))).toEqual(['summary', 'keyPoints.0']);
  });
});

describe('withNote', () => {
  it('adds a note after the ones there, or starts the notes', () => {
    expect(withNote(vocab({ notes: 'First. ' }), ' Second.')).toEqual(
      vocab({ notes: 'First.\n\nSecond.' }),
    );
    expect(withNote(vocab({ notes: ' ' }), 'Only.')).toEqual(vocab({ notes: 'Only.' }));
    expect(withNote({ kind: 'grammar', content: GRAMMAR }, 'Only.')).toEqual({
      kind: 'grammar',
      content: { ...GRAMMAR, notes: 'Only.' },
    });
    expect(withNote({ kind: 'question', content: QUESTION }, 'Only.')).toEqual({
      kind: 'question',
      content: { ...QUESTION, notes: 'Only.' },
    });
  });
});
