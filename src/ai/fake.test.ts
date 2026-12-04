import { describe, expect, it } from 'vitest';
import { AiError } from './client';
import { createFakeClient, FAKE_TRANSCRIPT } from './fake';

const learner = { languages: ['uz', 'ru'], aboutMe: '' } as const;
const fake = createFakeClient();

describe('the fake AI client', () => {
  it.each([
    ['regardless', null, 'vocab'],
    ['Why is a B-tree wide?', null, 'question'],
    ['present perfect vs past simple', null, 'grammar'],
    ['regardless', 'question', 'question'],
  ] as const)(
    'drafts %j as a valid %s proposal when the kind is %s',
    async (text, kind, expected) => {
      const proposal = await fake.draft({ ...learner, text, kind, topics: ['Words'] });

      expect(proposal.kind).toBe(expected);
      expect(proposal.topics).toEqual(['Words']);
    },
  );

  it('fails a text marked [fail], so error states can be tested', async () => {
    const error = await fake
      .draft({ ...learner, text: 'regardless [fail]', kind: null, topics: [] })
      .catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(AiError);
  });

  it('keeps the kind and content when it refines', async () => {
    const proposal = await fake.draft({ ...learner, text: 'regardless', kind: null, topics: [] });

    const refined = await fake.refine({
      ...learner,
      proposal,
      request: 'More examples',
      topics: [],
    });

    expect(refined.kind).toBe('vocab');
    expect(refined.content).toMatchObject({
      term: 'regardless',
      notes: expect.stringContaining('More examples'),
    });
  });

  it('checks whether the sentence uses the term', async () => {
    const check = (sentence: string) =>
      fake.checkSentence({ term: 'regardless', definition: 'x', sentence });

    expect((await check('We went Regardless of the rain.')).verdict).toBe('correct');
    expect((await check('We went anyway.')).verdict).toBe('wrong');
  });

  it('hears the same words in every clip', async () => {
    expect(await fake.transcribe({ audio: '', mimeType: 'audio/webm', languages: [] })).toBe(
      FAKE_TRANSCRIPT,
    );
  });
});
