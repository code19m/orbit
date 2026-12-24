import * as v from 'valibot';
import { describe, expect, it } from 'vitest';
import { type Proposal, VocabContentSchema } from '~/domain/content';
import { AiError } from './client';
import { audioType, createAiClient, type Generate, type GenerateRequest } from './core';
import {
  ANSWER_JSON_SCHEMA,
  proposalJsonSchema,
  SENTENCE_CHECK_JSON_SCHEMA,
  TRANSCRIPT_JSON_SCHEMA,
} from './json-schemas';
import {
  ASK_SYSTEM,
  CHECK_SYSTEM,
  DRAFT_SYSTEM,
  PROMPT_VERSION,
  REFINE_SYSTEM,
  TRANSCRIBE_SYSTEM,
} from './prompts';

const vocab = {
  term: 'regardless',
  ipa: { us: '/rɪˈɡɑːrdləs/', uk: '/rɪˈɡɑːdləs/' },
  senses: [{ partOfSpeech: 'adverb', definition: 'Without being affected by something.' }],
  examples: ['We went regardless of the rain.'],
  gaps: [{ sentence: 'We went ___ of the rain.', answer: 'regardless', alternatives: [] }],
  family: [],
  mistakes: [],
};

const vocabContent = v.parse(VocabContentSchema, vocab);

const question = {
  question: 'What is a B-tree and why do databases use it?',
  summary: 'A balanced tree with wide nodes that keeps disk reads low.',
  keyPoints: ['Balanced', 'Few disk reads per lookup'],
};

/** A model that answers with `answer` and keeps every request it got. */
function model(answer: unknown) {
  const requests: GenerateRequest[] = [];
  const generate: Generate = async (request) => {
    requests.push(request);
    return typeof answer === 'string' ? answer : JSON.stringify(answer);
  };
  return { client: createAiClient(generate, 'test-model'), requests };
}

const draftRequest = {
  text: 'regardless',
  kind: null,
  topics: [],
  languages: ['uz'],
  aboutMe: '',
} as const;

const failure = (promise: Promise<unknown>) =>
  promise.then(
    () => null,
    (error: unknown) => (error instanceof AiError ? error.reason : error),
  );

describe('createAiClient', () => {
  it('reports the model and prompt version that every proposal stores', () => {
    const client = createAiClient(() => Promise.reject(new AiError('failed')), 'test-model');

    expect([client.model, client.promptVersion]).toEqual(['test-model', PROMPT_VERSION]);
  });

  it('turns the content under the kind name into a proposal', async () => {
    const { client, requests } = model({ kind: 'vocab', vocab, level: 'Master' });
    const signal = new AbortController().signal;

    const proposal = await client.draft(draftRequest, { signal });

    expect(proposal).toMatchObject({ kind: 'vocab', level: 'master' });
    expect(proposal.content).toMatchObject({ term: 'regardless' });
    expect(requests[0]).toMatchObject({ system: DRAFT_SYSTEM, signal });
  });

  it('keeps the topics of a question, and the parts of one that asks several things', async () => {
    const extras = {
      topics: ['Databases'],
      split: ['What is a B-tree?', 'Why do databases use B-trees?'],
    };
    const { client } = model({ kind: 'question', question, level: 'master', ...extras });

    const proposal = await client.draft({ ...draftRequest, kind: 'question' });

    expect(proposal).toMatchObject({ kind: 'question', ...extras });
  });

  it('drops topics and parts the model gives to a word, which has neither', async () => {
    const extras = { topics: ['Databases'], split: ['One?', 'Two?'] };
    const { client } = model({ kind: 'vocab', vocab, level: 'master', ...extras });

    const proposal = await client.draft(draftRequest);

    expect(proposal).not.toHaveProperty('topics');
    expect(proposal).not.toHaveProperty('split');
  });

  it.each([
    ['text that is not JSON', 'Sure, here is the card:', null],
    [
      'a kind other than the one asked for',
      { kind: 'question', question, level: 'master' },
      'vocab',
    ],
    ['no kind', { vocab, level: 'master' }, null],
    [
      'content that fails validation',
      { kind: 'vocab', vocab: { term: 'x' }, level: 'master' },
      null,
    ],
  ] as const)('rejects %s as invalid output', async (_, answer, kind) => {
    const { client } = model(answer);

    expect(await failure(client.draft({ ...draftRequest, kind }))).toBe('invalid-output');
  });

  it('sends each task its own instructions and answer shape, with the learner languages', async () => {
    const requests: GenerateRequest[] = [];
    const client = createAiClient(async (request) => {
      requests.push(request);
      throw new AiError('failed');
    }, 'test-model');
    const proposal: Proposal = { kind: 'vocab', content: vocabContent, level: 'master' };
    const calls = [
      client.draft({ ...draftRequest, topics: ['Databases'] }),
      client.refine({ ...draftRequest, proposal, request: 'Shorter.' }),
      client.ask({ kind: 'vocab', content: vocabContent, question: 'Why?' }),
      client.checkSentence({ term: 'regardless', definition: 'x', sentence: 'y' }),
      client.transcribe({ audio: 'AAAA', mimeType: 'audio/webm', languages: ['uz'] }),
    ];
    await Promise.allSettled(calls);

    expect(requests.map(({ system, schema }) => ({ system, schema }))).toEqual([
      { system: DRAFT_SYSTEM, schema: proposalJsonSchema(null, ['uz'], ['Databases']) },
      { system: REFINE_SYSTEM, schema: proposalJsonSchema('vocab', ['uz']) },
      { system: ASK_SYSTEM, schema: ANSWER_JSON_SCHEMA },
      { system: CHECK_SYSTEM, schema: SENTENCE_CHECK_JSON_SCHEMA },
      { system: TRANSCRIBE_SYSTEM, schema: TRANSCRIPT_JSON_SCHEMA },
    ]);
  });

  it('keeps the kind when it refines a proposal', async () => {
    const { client } = model({ kind: 'question', question, level: 'master' });
    const proposal = await client.draft({ ...draftRequest, kind: 'question' });
    const { client: other } = model({ kind: 'vocab', vocab, level: 'master' });

    expect(await failure(other.refine({ ...draftRequest, proposal, request: 'shorter' }))).toBe(
      'invalid-output',
    );
    expect((await client.refine({ ...draftRequest, proposal, request: 'shorter' })).kind).toBe(
      'question',
    );
  });

  it('passes transport failures through unchanged', async () => {
    const client = createAiClient(() => Promise.reject(new AiError('quota')), 'test-model');

    expect(
      await failure(client.ask({ kind: 'vocab', content: vocabContent, question: 'Why?' })),
    ).toBe('quota');
  });

  it('returns the answer, the sentence check and the transcript', async () => {
    expect(
      await model({ answer: 'Because.' }).client.ask({
        kind: 'vocab',
        content: vocabContent,
        question: 'Why?',
      }),
    ).toBe('Because.');
    expect(
      await model({
        verdict: 'Minor',
        corrected: 'We went regardless.',
        explanation: 'An article.',
      }).client.checkSentence({
        term: 'regardless',
        definition: 'Without being affected.',
        sentence: 'We went regardless',
      }),
    ).toEqual({ verdict: 'minor', corrected: 'We went regardless.', explanation: 'An article.' });
    expect(
      await model({ text: '' }).client.transcribe({
        audio: 'AAAA',
        mimeType: 'audio/webm',
        languages: [],
      }),
    ).toBe('');
  });

  it('sends a voice clip as inline audio of a type Gemini accepts', async () => {
    const { client, requests } = model({ text: 'regardless' });

    await client.transcribe({
      audio: 'AAAA',
      mimeType: 'audio/mp4;codecs=mp4a.40.2',
      languages: ['uz'],
    });

    expect(requests[0]?.system).toBe(TRANSCRIBE_SYSTEM);
    expect(requests[0]?.parts[0]).toEqual({ inlineData: { mimeType: 'audio/m4a', data: 'AAAA' } });
  });
});

describe('audioType', () => {
  it.each([
    ['audio/webm;codecs=opus', 'audio/webm'],
    ['audio/ogg; codecs=opus', 'audio/ogg'],
    ['audio/mp4', 'audio/m4a'],
    ['Audio/X-M4A', 'audio/m4a'],
    ['', 'audio/webm'],
  ])('maps %j to %j', (input, expected) => {
    expect(audioType(input)).toBe(expected);
  });
});
