import type { ItemKind } from '~/domain/model';
import type { IconName } from '~/ui';

/**
 * What each kind is called in the interface (screens.md §5, Capture). A module of its own, so a
 * screen that needs only the names does not load the card view with them.
 */
export const KIND_LABELS: Readonly<Record<ItemKind, string>> = {
  vocab: 'Word or phrase',
  grammar: 'Grammar',
  question: 'Question',
};

/** Each kind as an icon: letters for words, a pilcrow for grammar, a question mark. */
export const KIND_ICONS: Readonly<Record<ItemKind, IconName>> = {
  vocab: 'letters',
  grammar: 'pilcrow',
  question: 'question',
};
