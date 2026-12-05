import { describe, expect, it } from 'vitest';
import {
  GrammarContentSchema,
  ProposalSchema,
  parseOrNull,
  QuestionContentSchema,
  SentenceCheckSchema,
  type VocabContent,
  VocabContentSchema,
} from './content';

const regard = {
  term: '  regard  ',
  ipa: { us: '/rɪˈɡɑːrd/', uk: '/rɪˈɡɑːd/' },
  senses: [
    {
      partOfSpeech: 'verb',
      definition: 'to think about someone or something in a particular way',
      translations: {
        uz: { text: 'hisoblamoq', note: 'used with "as": regard X as Y' },
        ru: { text: 'считать' },
      },
    },
  ],
  examples: ['She regards him as a friend.'],
  gaps: [{ sentence: 'I ___ this as my best work.', answer: 'regard', alternatives: [] }],
  family: [{ term: 'regardless (of)' }, { term: 'with regard to' }],
  mistakes: ['regardless, not irregardless'],
};

const stateless = {
  question: 'Why is a model API considered stateless?',
  summary: 'Each request carries the whole conversation; the server keeps nothing between calls.',
  keyPoints: ['The client resends history.', 'Any server can answer any request.'],
};

describe('content schemas', () => {
  it('accepts a vocab card and trims its text', () => {
    expect(parseOrNull(VocabContentSchema, regard)?.term).toBe('regard');
  });

  it.each([
    ['no usable gap', { gaps: [{ ...regard.gaps[0], sentence: 'No gap.' }] }],
    [
      'only a gap sentence with two gaps',
      { gaps: [{ ...regard.gaps[0], sentence: '___ and ___' }] },
    ],
    ['no examples', { examples: [] }],
    ['missing examples', { examples: undefined }],
    ['an empty term', { term: '   ' }],
    ['no IPA', { ipa: undefined }],
    ['an IPA that is too long', { ipa: { us: 'i'.repeat(81), uk: '' } }],
    ['no sense with a definition', { senses: [{ ...regard.senses[0], definition: ' ' }] }],
  ])('rejects a vocab card with %s', (_, change) => {
    expect(parseOrNull(VocabContentSchema, { ...regard, ...change })).toBeNull();
  });

  const sense = regard.senses[0] as (typeof regard.senses)[number];
  it.each<[string, Record<string, unknown>, (card: VocabContent) => unknown, unknown]>([
    [
      'empty or null optional fields count as absent',
      { register: '', notes: null, family: [{ term: 'regardless', note: '' }] },
      (card) => [card.register, card.notes, card.family[0]],
      [undefined, undefined, { term: 'regardless', note: undefined }],
    ],
    [
      'IPA may be empty, as on a card the learner wrote',
      { ipa: { us: ' ', uk: '' } },
      (card) => card.ipa,
      { us: '', uk: '' },
    ],
    [
      'a missing optional list is empty',
      { family: undefined, mistakes: null },
      (card) => [card.family, card.mistakes],
      [[], []],
    ],
    [
      'one bad gap is dropped and the good ones are kept',
      { gaps: [{ sentence: 'No gap here.', answer: 'x', alternatives: [] }, ...regard.gaps] },
      (card) => card.gaps.map((gap) => gap.sentence),
      ['I ___ this as my best work.'],
    ],
    [
      'a gap of any length becomes one marker',
      { gaps: [{ sentence: 'I ______ it.', answer: 'regard', alternatives: [] }] },
      (card) => card.gaps[0]?.sentence,
      'I ___ it.',
    ],
    [
      'missing translations are empty, as with no translation languages set',
      { senses: [{ partOfSpeech: 'verb', definition: 'to consider' }] },
      (card) => card.senses[0]?.translations,
      {},
    ],
    [
      'extra senses are cut to two',
      { senses: [sense, sense, sense] },
      (card) => card.senses.length,
      2,
    ],
    [
      'extra mistakes are cut to five',
      { mistakes: Array(7).fill('x') },
      (card) => card.mistakes.length,
      5,
    ],
    [
      'language codes in any case, without bad codes, at most three',
      {
        senses: [
          {
            ...sense,
            translations: {
              UZ: { text: 'a' },
              Uzbek: { text: 'b' },
              ru: { text: 'c' },
              de: { text: 'd' },
              ar: { text: 'e' },
            },
          },
        ],
      },
      (card) => Object.keys(card.senses[0]?.translations ?? {}),
      ['uz', 'ru', 'de'],
    ],
  ])('keeps a usable vocab card: %s', (_, change, read, expected) => {
    const card = parseOrNull(VocabContentSchema, { ...regard, ...change });
    expect(card && read(card)).toEqual(expected);
  });

  it('accepts grammar with practice prompts and translations', () => {
    const since = {
      title: 'Since vs for',
      rule: 'Use since with a starting point and for with a length of time.',
      pattern: 'since + point in time; for + period',
      examples: ['I have lived here since 2020.'],
      mistakes: [],
      translations: { ru: 'с (since), в течение (for)' },
      prompts: [
        { prompt: 'I have waited ___ two hours.', answer: 'for', explanation: 'A period.' },
      ],
    };
    expect(parseOrNull(GrammarContentSchema, since)).not.toBeNull();
    expect(parseOrNull(GrammarContentSchema, { ...since, prompts: [] })).toBeNull();
  });

  it('accepts a question with an optional example, plain text unless marked as code', () => {
    expect(parseOrNull(QuestionContentSchema, { ...stateless, example: null })?.example).toBe(
      undefined,
    );
    const plain = { ...stateless, example: { text: 'POST /v1/messages' } };
    expect(parseOrNull(QuestionContentSchema, plain)?.example).toEqual({
      text: 'POST /v1/messages',
      code: false,
    });
  });

  it('reads a proposal by its kind', () => {
    const proposal = parseOrNull(ProposalSchema, {
      kind: 'question',
      content: stateless,
      level: 'master',
      topics: ['LLMs'],
      split: ['What is stateless?', 'Why do APIs choose it?'],
    });
    expect(proposal?.kind).toBe('question');
  });

  it('reads a proposal written a little differently by the model', () => {
    const proposal = parseOrNull(ProposalSchema, {
      kind: 'question',
      content: stateless,
      level: ' Master ',
      topics: ['a', 'b', 'c', 'd'],
      split: [],
    });
    expect(proposal).toMatchObject({ level: 'master', topics: ['a', 'b', 'c'] });
    expect(proposal && 'split' in proposal ? proposal.split : undefined).toBeUndefined();
  });

  it('reads a sentence check with an empty correction as correct without one', () => {
    expect(
      parseOrNull(SentenceCheckSchema, { verdict: 'Correct', corrected: '', explanation: 'Fine.' }),
    ).toEqual({ verdict: 'correct', corrected: undefined, explanation: 'Fine.' });
  });

  it('rejects a proposal whose content does not match its kind', () => {
    const mismatched = { kind: 'vocab', content: stateless, level: 'master', topics: [] };
    expect(parseOrNull(ProposalSchema, mismatched)).toBeNull();
  });
});
