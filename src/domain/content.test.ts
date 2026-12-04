import { describe, expect, it } from 'vitest';
import {
  GrammarContentSchema,
  ProposalSchema,
  parseOrNull,
  QuestionContentSchema,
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
    ['a gap sentence without the gap', { gaps: [{ ...regard.gaps[0], sentence: 'No gap.' }] }],
    ['a gap sentence with two gaps', { gaps: [{ ...regard.gaps[0], sentence: '___ and ___' }] }],
    ['no examples', { examples: [] }],
    ['an empty term', { term: '   ' }],
    [
      'an invalid language code',
      { senses: [{ ...regard.senses[0], translations: { Uzbek: { text: 'x' } } }] },
    ],
    [
      'more than three translation languages',
      {
        senses: [
          {
            ...regard.senses[0],
            translations: {
              uz: { text: 'a' },
              ru: { text: 'b' },
              de: { text: 'c' },
              ar: { text: 'd' },
            },
          },
        ],
      },
    ],
  ])('rejects a vocab card with %s', (_, change) => {
    expect(parseOrNull(VocabContentSchema, { ...regard, ...change })).toBeNull();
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

  it('accepts a question with an optional code example', () => {
    expect(parseOrNull(QuestionContentSchema, stateless)).not.toBeNull();
    const withCode = { ...stateless, example: { text: 'POST /v1/messages', code: true } };
    expect(parseOrNull(QuestionContentSchema, withCode)?.example?.code).toBe(true);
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

  it('rejects a proposal whose content does not match its kind', () => {
    const mismatched = { kind: 'vocab', content: stateless, level: 'master', topics: [] };
    expect(parseOrNull(ProposalSchema, mismatched)).toBeNull();
  });
});
