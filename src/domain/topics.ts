import type { ItemKind } from './model';
import { foldApostrophes } from './text';

/**
 * Topics (architecture.md §3, Topic; ADR 0019). The learner keeps one list of them in Settings,
 * and an item can only have topics from that list. Nothing else makes a topic: not an approval,
 * and not the AI.
 */

/** The topic of everything that teaches English. It is always on the list, and stays as it is. */
export const ENGLISH = { id: 'english', name: 'English' } as const;

/**
 * The start of the id of a topic that the learner added to the list. Topics that earlier
 * versions made while approving cards have other ids, which is how the clean-up finds them.
 */
const LISTED_PREFIX = 'list-';

/** The id to store a new topic of the learner's list under, from a random one. */
export function listedTopicId(random: string): string {
  return `${LISTED_PREFIX}${random}`;
}

/** True for English and for the topics the learner added to the list. */
export function isListedTopic(topicId: string): boolean {
  return topicId === ENGLISH.id || topicId.startsWith(LISTED_PREFIX);
}

/** The kinds that teach English. */
export const ENGLISH_KINDS: readonly ItemKind[] = ['vocab', 'grammar'];

/**
 * The topics an item gets. Words and grammar rules are English and nothing else; a study
 * question gets the topics chosen for it, which can be none.
 */
export function topicIdsFor(kind: ItemKind, chosen: readonly string[]): string[] {
  return ENGLISH_KINDS.includes(kind) ? [ENGLISH.id] : [...chosen];
}

/** The topics to filter by. With only one on the list there is nothing to choose between. */
export function topicFilters<T>(topics: readonly T[]): readonly T[] {
  return topics.length > 1 ? topics : [];
}

/**
 * Topic names. Voice input and paste can bring "é" as "e" plus a combining accent, and
 * keyboards type the apostrophe in "O‘zbek" in several ways. Such names look the same to the
 * learner, so they must be one topic.
 */

/** A topic name as stored: one Unicode form (NFC), without extra spaces. */
export function tidyTopicName(name: string): string {
  return name.normalize('NFC').trim().replace(/\s+/g, ' ');
}

/** The same key for names that differ only in case, spaces, Unicode form or apostrophe. */
export function topicKey(name: string): string {
  return foldApostrophes(tidyTopicName(name)).toLowerCase();
}

/** The topic with this name, as {@link topicKey} compares names. */
export function topicNamed<T extends { name: string }>(
  topics: readonly T[],
  name: string,
): T | undefined {
  const key = topicKey(name);
  return topics.find((topic) => topicKey(topic.name) === key);
}
