import type { ItemKind, Level, Template } from './model';
import type { Settings } from './settings';

/**
 * Which cards an item has (ADR 0007, architecture.md §3).
 * vocab: recognize, plus recall at Master. grammar: apply. question: answer.
 */
export function templatesFor(kind: ItemKind, level: Level): Template[] {
  switch (kind) {
    case 'vocab':
      return level === 'master' ? ['recognize', 'recall'] : ['recognize'];
    case 'grammar':
      return ['apply'];
    case 'question':
      return ['answer'];
  }
}

/** The memory target for a level, from Settings. */
export function retentionFor(level: Level, retention: Settings['retention']): number {
  return retention[level];
}

export interface ExistingCard {
  template: Template;
  suspended: boolean;
}

export interface CardChanges {
  /** Templates with no card yet. */
  create: Template[];
  /** Cards the item no longer needs. Suspended, not deleted, so their history stays. */
  suspend: Template[];
  /** Suspended cards the item needs again. */
  resume: Template[];
}

/**
 * What to change when an item is approved, changes level, or is archived or restored.
 * `active` is false for an archived item: every card is suspended.
 */
export function cardChanges(
  kind: ItemKind,
  level: Level,
  active: boolean,
  existing: readonly ExistingCard[],
): CardChanges {
  const wanted = new Set<Template>(active ? templatesFor(kind, level) : []);
  const byTemplate = new Map(existing.map((card) => [card.template, card]));
  return {
    create: [...wanted].filter((template) => !byTemplate.has(template)),
    suspend: existing
      .filter((card) => !card.suspended && !wanted.has(card.template))
      .map((card) => card.template),
    resume: existing
      .filter((card) => card.suspended && wanted.has(card.template))
      .map((card) => card.template),
  };
}
