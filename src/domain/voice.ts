import type { LanguageCode } from './content';
import { cutText } from './text';

/**
 * Voice input (screens.md §1, ADR 0021): which speech model hears a field, and how what was
 * heard is written into it.
 */

/**
 * One way to listen: a model, which is one download, in one of its modes. A mode writes every
 * language it hears in that language's own script, also when they are mixed in one sentence.
 */
export interface Ear {
  readonly model: VoiceModel;
  readonly mode: string;
  /**
   * The mode that hears what this one writes nothing for. A mode for English alone can take a
   * strong accent for another language, and leave out most of a sentence.
   */
  readonly fallback?: string | undefined;
  /** It hears English, so it can lean on the list of English words. */
  readonly english: boolean;
}

/**
 * The models that cover English and every language Settings offers, with the modes Orbit uses.
 * Of a model's modes that hear a language, the one that listens for the least else comes first:
 * it guesses less.
 */
const EARS = [
  { model: 'en-ru-uk', mode: 'en', hears: ['en'] },
  { model: 'en-ru-uk', mode: 'ru', hears: ['ru', 'en'] },
  { model: 'en-ru-uk', mode: 'uk', hears: ['uk', 'en'] },
  { model: 'uz', mode: 'en', fallback: 'uz-Latin-Russian', hears: ['en'] },
  { model: 'uz', mode: 'uz-Latn', hears: ['uz', 'en'] },
  { model: 'uz', mode: 'uz-Cyrl', hears: ['ru'] },
  { model: 'uz', mode: 'uz-Latin-Russian', hears: ['uz', 'ru', 'en'] },
  { model: 'en-es-it-pt', mode: 'en', hears: ['en'] },
  { model: 'en-es-it-pt', mode: 'es', hears: ['es'] },
  { model: 'en-es-it-pt', mode: 'it', hears: ['it'] },
  { model: 'en-es-it-pt', mode: 'pt', hears: ['pt'] },
  { model: 'en-fa', mode: 'en', hears: ['en'] },
  { model: 'en-fa', mode: 'fa', hears: ['fa'] },
  { model: 'ar', mode: 'ar', hears: ['ar'] },
  { model: 'fr-de', mode: 'fr', hears: ['fr'] },
  { model: 'fr-de', mode: 'de', hears: ['de'] },
  { model: 'hi-mr-ur', mode: 'hi-Deva', hears: ['hi'] },
  { model: 'hi-mr-ur', mode: 'ur', hears: ['ur'] },
  { model: 'ja', mode: 'ja', hears: ['ja'] },
  { model: 'kk-ky', mode: 'kk', hears: ['kk'] },
  { model: 'kk-ky', mode: 'ky', hears: ['ky'] },
  { model: 'ko', mode: 'ko', hears: ['ko'] },
  { model: 'tg', mode: 'tg', hears: ['tg'] },
  { model: 'tk', mode: 'tk', hears: ['tk'] },
  { model: 'tr-az', mode: 'tr', hears: ['tr'] },
  { model: 'tr-az', mode: 'az', hears: ['az'] },
  { model: 'zh', mode: 'zh-Hans', hears: ['zh'] },
] as const satisfies readonly (Pick<Ear, 'mode' | 'fallback'> & {
  model: string;
  hears: readonly LanguageCode[];
})[];

export type VoiceModel = (typeof EARS)[number]['model'];

const MODELS = [...new Set(EARS.map((ear) => ear.model))].map((model) => ({
  model,
  hears: EARS.filter((ear) => ear.model === model).flatMap<LanguageCode>((ear) => ear.hears),
}));

/** The base language: "pt-BR" is heard as "pt". */
const base = (code: LanguageCode) => code.toLowerCase().split('-')[0] as string;

/**
 * As few of `options` as hear all these languages: again and again the one that hears the most
 * of those still missing, and of equals the first. A language that none of them hears is left
 * out.
 */
function cover<T extends { readonly hears: readonly LanguageCode[] }>(
  languages: readonly LanguageCode[],
  options: readonly T[],
): T[] {
  const chosen: T[] = [];
  let missing = [...new Set(languages.map(base))];
  for (;;) {
    let best: T | undefined;
    let rest = missing;
    for (const option of options) {
      const left = missing.filter((code) => !option.hears.includes(code));
      if (left.length < rest.length) [best, rest] = [option, left];
    }
    if (!best) return chosen;
    chosen.push(best);
    missing = rest;
  }
}

/**
 * The models to have on the device for a learner with these translation languages: they hear
 * those and English, with as few downloads as that takes. Uzbek and Russian take one.
 */
export function voiceModels(languages: readonly LanguageCode[]): VoiceModel[] {
  return cover([...languages, 'en'], MODELS).map(({ model }) => model);
}

/**
 * How to listen for these languages with the models on the device. One ear hears them all at
 * once; several listen to the same words, and the surest one is right.
 */
export function earsFor(languages: readonly LanguageCode[], models: readonly VoiceModel[]): Ear[] {
  const ears = EARS.filter((ear) => models.includes(ear.model));
  return cover<(typeof EARS)[number]>(languages, ears).map((ear) => ({
    model: ear.model,
    mode: ear.mode,
    fallback: 'fallback' in ear ? ear.fallback : undefined,
    english: ear.hears.some((code) => code === 'en'),
  }));
}

/** What a field holds. It says how a few words are written into it. */
export type Writing =
  /** Sentences, such as a note or a question: written as they were heard. */
  | 'text'
  /** A word, a phrase or a sentence, as in Capture: a few words count as a phrase. */
  | 'entry'
  /** Entries, each on a line of its own. A sentence is one, and so is a word said alone. */
  | 'entries'
  /** Never a sentence, such as a card's term: no capital and no full stop. */
  | 'phrase'
  /** A name, such as a topic's: a capital, but no full stop. */
  | 'name';

/**
 * For a cough, a laugh or a bang, the Uzbek model writes "Music." or "Okay." in Uzbek, as a
 * sentence of its own.
 */
const NOISES = /(^|[.!?…]\s+)(?:(?:Musiqa|Xöp|Мусиқа|Хўп)(?:[.!?…]+\s*|$))+/gu;

/** The Uzbek model writes Uzbek in its newest alphabet. Orbit and most of the web use the one before. */
const UZBEK_LETTERS: Readonly<Record<string, string>> = {
  ş: 'sh',
  Ş: 'Sh',
  ç: 'ch',
  Ç: 'Ch',
  ö: 'oʻ',
  Ö: 'Oʻ',
  ğ: 'gʻ',
  Ğ: 'Gʻ',
};

/**
 * The Uzbek model writes the Uzbek apostrophe in English too: "itʼs". This finds it there, and
 * leaves the Uzbek words that look alike: "taʼm", "feʼl", "baʼs".
 */
const ENGLISH_APOSTROPHE =
  /\b(?:I(?=ʼm\b)|o(?=ʼclock\b)|(?:I|you|s?he|it|we|they|who|that|there)(?=ʼd\b)|(?!(?:ba|ya)ʼs\b)[a-z]+(?=ʼ(?:s|ll|re|ve)\b)|[a-z]*n(?=ʼt\b))ʼ/gi;

/** English words that have a capital everywhere, and that a learner may say alone. */
const ALWAYS_CAPITAL = new Set(
  `Monday Tuesday Wednesday Thursday Friday Saturday Sunday January February April June July August
  September October November December Christmas English British American Uzbek Russian European
  Asian African Arabic Chinese Dutch French German Greek Hindi Indian Italian Japanese Kazakh Korean
  Kyrgyz Latin Persian Polish Portuguese Spanish Tajik Turkish Turkmen Ukrainian Urdu`.split(/\s+/),
);

/** Marks at the start and at the end of what was said, which no phrase or name has there. */
const MARKS_BEFORE = /^[\s"'“”„«»‹›‘’¿¡([{–—-]+/u;
const MARKS_AFTER = /[\s"'“”„«»‹›‘’.,;:!?…)\]}–—。、，！？；：،؛؟۔।॥-]+$/u;

/** A letter or a mark of Chinese or Japanese, which have no spaces: the last one, and the first. */
const WIDE = '[\\p{scx=Han}\\p{scx=Hiragana}\\p{scx=Katakana}，！？：；（）]';
const WIDE_END = `${WIDE}[”’]?`;
const WIDE_START = `[“‘]?${WIDE}`;
const ENDS_WIDE = new RegExp(`${WIDE_END}$`, 'u');
const BEGINS_WIDE = new RegExp(`^${WIDE_START}`, 'u');
/** The engine leaves some between sentences. */
const SPACE_BESIDE_WIDE = new RegExp(`\\s+(?=${WIDE_START})|(${WIDE_END})\\s+`, 'gu');

/** The space between two sentences. None starts with a small letter: "at 5 p.m. tomorrow". */
const BETWEEN_SENTENCES = /([.!?…؟۔।])\s+(?![\s\p{Ll}])|([。！？])\s*(?=\S)/gu;

/** Whether a full stop here only shortens the word before it, so that the sentence goes on. */
function shortens(before: string, after: string): boolean {
  if (/(?:^|\s)(?:Mr|Mrs|Ms|Dr|Prof|vs)$/.test(before)) return true;
  // The first word of a sentence has a capital anyway, so it need not be a name.
  const afterName = /[^.!?…\s]\s+\p{Lu}[\p{L}\p{M}'-]*\s\p{L}+$/u.test(before);
  // "in St. Petersburg", but "on Main St. It"
  if (/(?:^|\s)St$/.test(before)) return !afterName;
  // "J. K. Rowling" and "is John F. Kennedy", but "take vitamin C. It" and "in World War I. It"
  return (
    /(?:^|[.!?…]\s)\p{Lu}$/u.test(before) ||
    (/\s\p{Lu}$/u.test(before) &&
      ((afterName && !before.endsWith('I')) || /^\p{Lu}\./u.test(after)))
  );
}

/** One to three words that are no question: "Take into account." */
const isPhrase = (text: string) =>
  /^[^.!?…。！？؟۔।]+[.。۔।]?$/u.test(text) && text.split(/\s+/).length <= 3;

/** `text` with a small first letter, unless its first word has a capital everywhere. */
function small(text: string, ear: Ear): string {
  const [first] = /^[\p{L}\p{M}']*/u.exec(text) as RegExpExecArray;
  const language = base(ear.mode);
  const keeps =
    // German nouns have capitals.
    language === 'de' ||
    // "API", "JavaScript"
    /\p{Lu}/u.test(first.slice(1)) ||
    (ear.english && (/^I\b/.test(first) || ALWAYS_CAPITAL.has(first)));
  return keeps ? text : text.charAt(0).toLocaleLowerCase(language) + text.slice(1);
}

/**
 * What a model heard, in the spelling that Orbit uses and as a field of this kind holds it. Empty
 * when it heard no words.
 */
export function writeDown(heard: string, ear: Ear, writes: Writing): string {
  if (writes === 'entries') {
    return heard
      .replace(BETWEEN_SENTENCES, (space: string, mark = '', wide = '', at: number) => {
        const before = heard.slice(0, at);
        const goesOn = mark === '.' && shortens(before, heard.slice(at + space.length));
        return goesOn ? space : `${mark}${wide}\n`;
      })
      .split('\n')
      .map((said) => writeDown(said, ear, 'entry'))
      .filter((entry) => entry !== '')
      .join('\n');
  }
  let text = heard;
  if (ear.model === 'uz') {
    text = text
      .replace(NOISES, '$1')
      .replace(/[şŞçÇöÖğĞ]/g, (letter) => UZBEK_LETTERS[letter] as string)
      .replace(ENGLISH_APOSTROPHE, (match) => `${match.slice(0, -1)}'`);
  }
  if (ear.model === 'zh' || ear.model === 'ja') text = text.replace(SPACE_BESIDE_WIDE, '$1');
  if (!/[\p{L}\p{N}]/u.test(text)) return '';
  text = text
    .trim()
    // A word said alone may come in quotation marks, or as a sentence that breaks off.
    .replace(/^["“„«]([^"“”„«»]*)["“”»]([.!?]?)$/u, '$1$2')
    .replace(/\s*(?:\.{2,}|…)$/u, '');
  if (writes === 'text') return text;
  if (writes === 'name') return text.replace(MARKS_BEFORE, '').replace(MARKS_AFTER, '');
  if (writes !== 'phrase' && !isPhrase(text)) return text;
  return small(text.replace(MARKS_BEFORE, '').replace(MARKS_AFTER, ''), ear);
}

/** What goes between two pieces of a line. */
const space = (left: string, right: string) =>
  ENDS_WIDE.test(left) && BEGINS_WIDE.test(right) ? '' : ' ';

/** A field's text and the caret in it. */
export interface FieldText {
  readonly value: string;
  readonly caret: number;
}

/** Where words go in a field: between the text before and after the caret. */
export interface Place {
  readonly before: string;
  readonly after: string;
  /** What was selected there. The words take its place, but for the line breaks at its ends. */
  readonly selected?: string;
}

/**
 * Puts what was heard into a field, with the spaces and the capital that belong there. `max` is
 * the most characters the field takes. Null when no words were heard.
 */
export function insertHeard(
  heard: string,
  ear: Ear,
  writes: Writing,
  place: Place,
  max = Number.POSITIVE_INFINITY,
): FieldText | null {
  const { selected = '' } = place;
  // A line that is selected as a whole may have taken its line break along.
  const [first] = /^\n*/.exec(selected) as RegExpExecArray;
  const [last] = /\n*$/.exec(selected.slice(first.length)) as RegExpExecArray;
  let before = place.before + first;
  let after = last + place.after;
  const replaces = selected.length > first.length + last.length;
  const inEntry = !/(?:^|\n)$/.test(before) || !/^(?:\n|$)/.test(after);
  if (writes === 'entries' && replaces && inEntry) {
    // A part of an entry was selected, so what takes its place is a part of it too.
    return insertHeard(heard, ear, 'entry', { before, after }, max);
  }
  let text = writeDown(heard, ear, writes);
  if (text === '') return null;
  if (writes === 'entries') {
    const [rest] = /^[^\n]*/.exec(after) as RegExpExecArray;
    if (before === '' || before.endsWith('\n')) {
      if (rest !== '') text += '\n';
    } else {
      // In the middle of an entry: the new ones come after it.
      before += rest;
      after = after.slice(rest.length);
      text = `\n${text}`;
    }
  } else {
    const inLine = before !== '' && !/[\n"“„«([{]$/.test(before);
    // It goes on with a sentence, or comes before one.
    if (writes !== 'name' && inLine && !/[.!?…:]\s*$/.test(before)) text = small(text, ear);
    if (/^[^\n]*\S/.test(after)) text = text.replace(/[.。۔।]$/u, '');
    if (inLine && !/\s$/.test(before)) text = space(before, text) + text;
    if (/^[\p{L}\p{N}]/u.test(after)) text += space(text, after);
  }
  text = cutText(text, Math.max(0, max - before.length - after.length));
  return { value: before + text + after, caret: (before + text).trimEnd().length };
}
