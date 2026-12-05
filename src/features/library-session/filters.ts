import type { LibraryStatus } from '~/data/items';
import type { Item } from '~/data/schemas';
import { ITEM_KINDS, type ItemKind, LEVELS, type Level } from '~/domain/model';
import { foldApostrophes } from '~/domain/text';
import { kindOf, titleOf } from './words';

/**
 * The Library list's search and filters (screens.md §8). They live in the address, so Back
 * and reload keep them: `?q=regard&kind=vocab&level=master&topic=<id>&state=archived`.
 */
export interface Filters {
  q: string;
  kind: ItemKind | undefined;
  level: Level | undefined;
  topic: string | undefined;
  state: LibraryStatus;
}

type Params = Partial<Record<string, string | string[] | undefined>>;

const first = (value: string | string[] | undefined) => (Array.isArray(value) ? value[0] : value);

function oneOf<T extends string>(options: readonly T[], value: string | undefined): T | undefined {
  return options.find((option) => option === value);
}

/** The filters in an address; a value that means nothing is ignored. */
export function readFilters(params: Params): Filters {
  const topic = first(params.topic);
  return {
    q: first(params.q) ?? '',
    kind: oneOf(ITEM_KINDS, first(params.kind)),
    level: oneOf(LEVELS, first(params.level)),
    topic: topic === '' ? undefined : topic,
    state: first(params.state) === 'archived' ? 'archived' : 'active',
  };
}

/** The same text for the same filters, to keep something for each set of them. */
export function filtersKey(filters: Filters): string {
  return JSON.stringify([filters.q, filters.kind, filters.level, filters.topic, filters.state]);
}

/** How many filter chips are set away from their default; the search is not one of them. */
export function chosenFilters(filters: Filters): number {
  const set = [filters.kind, filters.level, filters.topic].filter((value) => value !== undefined);
  return set.length + (filters.state === 'archived' ? 1 : 0);
}

/** True when the list shows only some of a status's items. */
export function isFiltered(filters: Filters): boolean {
  return (
    filters.q.trim() !== '' ||
    filters.kind !== undefined ||
    filters.level !== undefined ||
    filters.topic !== undefined
  );
}

/**
 * Text compared without case or accents, so "cafe" finds "Café" and "o'zbek" finds "O‘zbek".
 * Apostrophes first: NFKD turns "´" into a space and a combining accent.
 */
function fold(text: string): string {
  return foldApostrophes(text).normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase();
}

/** What a search looks through: the title, what was captured, meanings and translations. */
function searchable(item: Item): string {
  const parts = [titleOf(item), item.text];
  if (item.kind === 'vocab' && item.content) {
    for (const sense of item.content.senses) {
      parts.push(sense.definition, ...Object.values(sense.translations).map((each) => each.text));
    }
  } else if (item.kind === 'grammar' && item.content) {
    parts.push(...Object.values(item.content.translations));
  } else if (item.kind === 'question' && item.content) {
    parts.push(item.content.summary);
  }
  return fold(parts.join('\n'));
}

// By item object: each snapshot brings new objects, and typing a search reads the same ones.
const searchTexts = new WeakMap<Item, string>();

function searchText(item: Item): string {
  let text = searchTexts.get(item);
  if (text === undefined) {
    text = searchable(item);
    searchTexts.set(item, text);
  }
  return text;
}

/** Whether an item passes the filters. A search matches when every word is found. */
export function matcher(filters: Filters): (item: Item) => boolean {
  const words = fold(filters.q).split(/\s+/).filter(Boolean);
  return (item) =>
    (filters.kind === undefined || kindOf(item) === filters.kind) &&
    (filters.level === undefined || item.level === filters.level) &&
    (filters.topic === undefined || item.topicIds.includes(filters.topic)) &&
    words.every((word) => searchText(item).includes(word));
}
