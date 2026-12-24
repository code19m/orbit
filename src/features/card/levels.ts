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

const VOCAB_HINT =
  'Recognize: you practise from the word to its meaning. Master: you also practise recalling the word from its meaning.';
const OTHER_HINT =
  'Recognize: you want to understand it, so reviews come less often. Master: you want to use or explain it, so reviews come more often.';

/** What the two levels mean for an item of this kind (learning-model.md §4). */
export function levelHint(kind: ItemKind): string {
  return kind === 'vocab' ? VOCAB_HINT : OTHER_HINT;
}
