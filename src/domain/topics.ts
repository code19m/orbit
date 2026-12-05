import { foldApostrophes } from './text';

/**
 * Topic names (architecture.md §3, Topic). Voice input and paste can bring "é" as "e" plus a
 * combining accent, and keyboards type the apostrophe in "O‘zbek" in several ways. Such names
 * look the same to the learner, so they must be one topic.
 */

/** A topic name as stored: one Unicode form (NFC), without extra spaces. */
export function tidyTopicName(name: string): string {
  return name.normalize('NFC').trim().replace(/\s+/g, ' ');
}

/** The same key for names that differ only in case, spaces, Unicode form or apostrophe. */
export function topicKey(name: string): string {
  return foldApostrophes(tidyTopicName(name)).toLowerCase();
}
