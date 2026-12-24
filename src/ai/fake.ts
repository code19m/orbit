import * as v from 'valibot';
import { type LanguageCode, type Proposal, ProposalSchema } from '~/domain/content';
import type { ItemKind } from '~/domain/model';
import { type AiClient, AiError, type DraftRequest } from './client';
import { PROMPT_VERSION } from './prompts';

/**
 * A deterministic stand-in for Gemini, for tests and end-to-end runs (`VITE_AI=fake`).
 * The same request always gets the same answer, and it never calls the network.
 * A text containing "[fail]" fails with `unavailable`, to exercise error states.
 */

export const FAKE_MODEL = 'fake';
/** What the fake hears in every voice clip. */
export const FAKE_TRANSCRIPT = 'regardless of the weather';

const FAIL_MARKER = '[fail]';

function guessKind(text: string): ItemKind {
  if (/\?\s*$|^(why|what|how|when|explain)\b/i.test(text)) return 'question';
  if (/\b(tense|grammar|vs\.?|versus|rule)\b/i.test(text)) return 'grammar';
  return 'vocab';
}

const translations = <T>(languages: readonly LanguageCode[], value: (code: LanguageCode) => T) =>
  Object.fromEntries(languages.map((code) => [code, value(code)]));

function content(kind: ItemKind, text: string, languages: readonly LanguageCode[]) {
  switch (kind) {
    case 'vocab':
      return {
        term: text,
        ipa: { us: '/ˈfeɪk/', uk: '/ˈfeɪk/' },
        senses: [
          {
            partOfSpeech: 'phrase',
            definition: `The meaning of "${text}".`,
            translations: translations(languages, (code) => ({ text: `${text} (${code})` })),
          },
        ],
        examples: [`I use "${text}" at work.`, `She said "${text}" twice.`, `"${text}" is common.`],
        gaps: [
          { sentence: 'I use ___ at work.', answer: text, alternatives: [] },
          { sentence: 'She said ___ twice.', answer: text, alternatives: [] },
        ],
        family: [{ term: `${text} family` }],
        mistakes: [],
      };
    case 'grammar':
      return {
        title: text,
        rule: `The rule for ${text}.`,
        pattern: 'subject + verb',
        examples: [`An example of ${text}.`],
        mistakes: [],
        translations: translations(languages, (code) => `${text} (${code})`),
        prompts: [{ prompt: 'Complete: I ___ here.', answer: 'live', explanation: 'A fact.' }],
      };
    case 'question':
      return {
        question: text,
        summary: `A short answer to: ${text}`,
        keyPoints: ['The first key point.', 'The second key point.'],
      };
  }
}

function proposalFor(request: DraftRequest): Proposal {
  if (request.text.includes(FAIL_MARKER)) throw new AiError('unavailable');
  const kind = request.kind ?? guessKind(request.text);
  const text = request.text.toLowerCase();
  return v.parse(ProposalSchema, {
    kind,
    content: content(kind, request.text.trim(), request.languages),
    level: kind === 'vocab' ? 'master' : 'recognize',
    // A topic fits a question that names it.
    topics: request.topics.filter((topic) => text.includes(topic.toLowerCase())),
  });
}

export function createFakeClient(options: { delayMs?: number } = {}): AiClient {
  const wait = () => new Promise<void>((resolve) => setTimeout(resolve, options.delayMs ?? 0));
  return {
    model: FAKE_MODEL,
    promptVersion: PROMPT_VERSION,
    async draft(request) {
      await wait();
      return proposalFor(request);
    },
    async refine(request) {
      await wait();
      if (request.request.includes(FAIL_MARKER)) throw new AiError('unavailable');
      const notes = `Changed as asked: ${request.request}`;
      return v.parse(ProposalSchema, {
        ...request.proposal,
        content: { ...request.proposal.content, notes },
      });
    },
    async ask(request) {
      await wait();
      return `About ${request.kind}: ${request.question}`;
    },
    async checkSentence(request) {
      await wait();
      const used = request.sentence.toLowerCase().includes(request.term.toLowerCase());
      return used
        ? { verdict: 'correct', explanation: 'The term is used correctly.' }
        : {
            verdict: 'wrong',
            corrected: `${request.sentence} (${request.term})`,
            explanation: `The sentence does not use "${request.term}".`,
          };
    },
    async transcribe() {
      await wait();
      return FAKE_TRANSCRIPT;
    },
  };
}
