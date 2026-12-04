/**
 * Valid stored documents, as the data layer writes them (src/data/). Rules tests change one
 * field at a time to show that each check holds.
 */

export const NOW = new Date('2026-12-05T10:00:00Z');

export const draft = (change: Record<string, unknown> = {}) => ({
  state: 'pending',
  claimId: null,
  leaseUntil: null,
  retryAt: null,
  attempts: 0,
  revision: 0,
  error: null,
  proposal: null,
  model: null,
  promptVersion: null,
  generatedAt: null,
  ...change,
});

export const inboxItem = (change: Record<string, unknown> = {}) => ({
  kind: null,
  lang: 'en',
  text: 'regardless',
  source: 'text',
  context: {},
  topicIds: [],
  status: 'inbox',
  draft: draft(),
  content: null,
  contentVersion: 1,
  level: null,
  parentId: null,
  siblingKey: 'i1',
  createdAt: NOW,
  updatedAt: NOW,
  approvedAt: null,
  ...change,
});

export const activeItem = (change: Record<string, unknown> = {}) =>
  inboxItem({
    kind: 'vocab',
    status: 'active',
    content: { term: 'regardless' },
    level: 'recognize',
    approvedAt: NOW,
    ...change,
  });

export const schedule = (change: Record<string, unknown> = {}) => ({
  dueAt: NOW,
  lastReviewAt: null,
  stability: 0,
  stabilityFast: 0,
  difficulty: 0,
  state: 0,
  scheduleStatus: 'new',
  scheduledDays: 0,
  learningStep: 0,
  reps: 0,
  lapses: 0,
  ...change,
});

export const card = (change: Record<string, unknown> = {}) => ({
  itemId: 'i1',
  template: 'recognize',
  kind: 'vocab',
  siblingKey: 'i1',
  topicIds: [],
  suspended: false,
  retention: 0.85,
  rotation: 0,
  fsrs: schedule(),
  createdAt: NOW,
  ...change,
});

export const review = (change: Record<string, unknown> = {}) => ({
  cardId: 'i1-recognize',
  itemId: 'i1',
  rating: 3,
  exercise: 'recognize',
  reviewedAt: NOW,
  elapsedMs: 8000,
  before: { s: 0, d: 0, r: 0 },
  sessionId: 's1',
  device: 'mobile',
  ...change,
});

export const topic = (change: Record<string, unknown> = {}) => ({
  name: 'LLMs',
  createdAt: NOW,
  ...change,
});

export const user = (change: Record<string, unknown> = {}) => ({
  settings: { theme: 'dark' },
  updatedAt: NOW,
  ...change,
});

/** Approved vocab content that passes VocabContentSchema. */
export const vocabContent = () => ({
  term: 'regard',
  ipa: { us: '/rɪˈɡɑːrd/', uk: '/rɪˈɡɑːd/' },
  senses: [
    {
      partOfSpeech: 'verb',
      definition: 'to think about someone or something in a particular way',
      translations: { uz: { text: 'hisoblamoq' }, ru: { text: 'считать' } },
    },
  ],
  examples: ['She regards him as a friend.'],
  gaps: [{ sentence: 'I ___ this as my best work.', answer: 'regard', alternatives: [] }],
  family: [{ term: 'regardless' }],
  mistakes: [],
});

/** Approved grammar content that passes GrammarContentSchema. */
export const grammarContent = () => ({
  title: 'Present perfect',
  rule: 'Use it for a past action that still matters now.',
  pattern: 'have or has + past participle',
  examples: ['I have finished the report.'],
  mistakes: [],
  translations: {},
  prompts: [
    {
      prompt: 'Say that the report is done.',
      answer: 'I have finished the report.',
      explanation: 'The result matters now.',
    },
  ],
});
