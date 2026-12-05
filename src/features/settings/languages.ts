import { languageName } from '~/ai/prompts';
import type { LanguageCode } from '~/domain/content';

/**
 * Languages offered for translations: the owner's Uzbek and Russian, the languages of the
 * region around them, and widely spoken ones. A stored code that is not listed still shows.
 */
const CHOICES: readonly LanguageCode[] = [
  'ar',
  'az',
  'de',
  'es',
  'fa',
  'fr',
  'hi',
  'it',
  'ja',
  'kk',
  'ko',
  'ky',
  'pt',
  'ru',
  'tg',
  'tk',
  'tr',
  'uk',
  'ur',
  'uz',
  'zh',
];

export interface LanguageChoice {
  value: LanguageCode;
  label: string;
}

/** The languages that can still be added, by name. */
export function languagesToAdd(chosen: readonly LanguageCode[]): LanguageChoice[] {
  return CHOICES.filter((code) => !chosen.includes(code))
    .map((code) => ({ value: code, label: languageName(code) }))
    .sort((a, b) => a.label.localeCompare(b.label, 'en'));
}
