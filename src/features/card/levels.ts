import { type ItemKind, LEVELS, type Level } from '~/domain/model';

/** What each level is called in the interface (learning-model.md §4). */
export const LEVEL_LABELS: Readonly<Record<Level, string>> = {
  recognize: 'Recognize',
  master: 'Master',
};

/** The levels as the learner chooses between them, Recognize first. */
export const LEVEL_OPTIONS: readonly { value: Level; label: string }[] = LEVELS.map((level) => ({
  value: level,
  label: LEVEL_LABELS[level],
}));

const LEVEL_NOTES: Readonly<Record<'vocab' | 'other', Readonly<Record<Level, string>>>> = {
  vocab: {
    recognize: 'Understand it when you meet it. You practise from the word to its meaning.',
    master: 'Use it yourself. You also practise recalling the word from its meaning.',
  },
  other: {
    recognize: 'Understand it when you meet it. Reviews come less often.',
    master: 'Explain or use it yourself. Reviews come more often.',
  },
};

/** One line on what a level means for an item of this kind (learning-model.md §4). */
export function levelNote(kind: ItemKind, level: Level): string {
  return LEVEL_NOTES[kind === 'vocab' ? 'vocab' : 'other'][level];
}
