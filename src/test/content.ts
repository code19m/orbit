import type { GrammarContent, QuestionContent, VocabContent } from '~/domain/content';

/**
 * Card content for component and feature tests, from the owner's real study material
 * (PRODUCT.md, Evidence on Hand). Translations are stored Russian first, so a test can see
 * them shown in the learner's order instead.
 */
export const VOCAB: VocabContent = {
  term: 'meticulous',
  ipa: { us: '/məˈtɪkjələs/', uk: '/məˈtɪkjʊləs/' },
  register: 'formal',
  senses: [
    {
      partOfSpeech: 'adjective',
      definition: 'Very careful about every small detail.',
      translations: {
        ru: { text: 'дотошный' },
        uz: { text: 'sinchkov', note: 'Also said of a strict inspector.' },
      },
    },
  ],
  examples: ['She keeps meticulous notes of every experiment.'],
  gaps: [{ sentence: 'He is ___ about testing.', answer: 'meticulous', alternatives: [] }],
  family: [{ term: 'meticulously', note: 'adverb' }],
  mistakes: ['Not "meticulious".'],
};

export const GRAMMAR: GrammarContent = {
  title: 'Third conditional',
  rule: 'Talks about a past that did not happen and its imagined result.',
  pattern: 'if + past perfect, would have + past participle',
  examples: ['If I had left earlier, I would have caught the train.'],
  mistakes: ['Not "If I would have known".'],
  translations: { uz: 'Shart mayli, o‘tgan zamon.' },
  prompts: [
    {
      prompt: 'If she ___ (study), she would have passed.',
      answer: 'had studied',
      explanation: 'The if part takes the past perfect.',
    },
  ],
};

export const QUESTION: QuestionContent = {
  question: 'Why is a model API considered stateless?',
  summary: 'Each request carries the whole conversation; the server keeps nothing between calls.',
  keyPoints: ['The client resends the history.', 'Any server can answer any request.'],
  example: { text: 'messages = [*history, new_message]', code: true },
};
