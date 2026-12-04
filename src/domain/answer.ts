import type { SentenceCheck } from './content';
import { Rating } from './model';

/**
 * Grading of typed and spoken answers (learning-model.md §6, §10).
 * A typed answer matches after normalisation, with at most one typo inside one word of 5 or
 * more letters. A known look-alike (a family word, or a word the card names as a common
 * mistake) is never a typo: "affect" for "effect" is a different word.
 */

/** Words with at least this many letters may have one typo. */
export const TYPO_MIN_LETTERS = 5;

export type AnswerMatch = 'exact' | 'typo' | 'wrong';

/**
 * Lower case, no punctuation or apostrophes, single spaces. "Don’t  stop!" → "dont stop".
 * U+02BB and U+02BC are letters in Unicode, but Uzbek keyboards type them as apostrophes.
 */
export function normalizeAnswer(text: string): string {
  return text
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[‐-―-]/g, ' ')
    .replace(/[\p{P}\p{S}\u02BB\u02BC]/gu, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Edit distance with adjacent swaps counted as one edit (optimal string alignment).
 * Stops early and returns `limit + 1` once the distance is known to exceed `limit`.
 */
export function editDistance(a: string, b: string, limit: number): number {
  const x = [...a];
  const y = [...b];
  if (Math.abs(x.length - y.length) > limit) return limit + 1;
  const width = y.length + 1;
  // d[i * width + j] is the distance between the first i chars of x and the first j of y.
  const d = new Int32Array((x.length + 1) * width);
  const at = (i: number, j: number) => d[i * width + j] as number;
  for (let j = 0; j <= y.length; j++) d[j] = j;
  for (let i = 1; i <= x.length; i++) {
    d[i * width] = i;
    let rowMin = i;
    for (let j = 1; j <= y.length; j++) {
      const cost = x[i - 1] === y[j - 1] ? 0 : 1;
      let value = Math.min(at(i - 1, j) + 1, at(i, j - 1) + 1, at(i - 1, j - 1) + cost);
      if (i > 1 && j > 1 && x[i - 1] === y[j - 2] && x[i - 2] === y[j - 1]) {
        value = Math.min(value, at(i - 2, j - 2) + 1);
      }
      d[i * width + j] = value;
      rowMin = Math.min(rowMin, value);
    }
    if (rowMin > limit) return limit + 1;
  }
  return at(x.length, y.length);
}

/** True when `given` differs from `target` by one edit inside one word of 5+ letters. */
function oneTypo(given: string, target: string): boolean {
  const givenWords = given.split(' ');
  const targetWords = target.split(' ');
  if (givenWords.length !== targetWords.length) return false;
  let typos = 0;
  for (const [index, want] of targetWords.entries()) {
    const got = givenWords[index] as string;
    if (got === want) continue;
    if ([...want].length < TYPO_MIN_LETTERS || editDistance(got, want, 1) > 1) return false;
    typos++;
  }
  return typos === 1;
}

/**
 * Compares an answer with the expected answer and its accepted alternatives.
 * `lookAlikes` are words that must not pass as a typo (see {@link lookAlikesOf}).
 */
export function matchAnswer(
  answer: string,
  expected: string,
  alternatives: readonly string[] = [],
  lookAlikes: readonly string[] = [],
): AnswerMatch {
  const given = normalizeAnswer(answer);
  if (given === '') return 'wrong';
  const targets = [expected, ...alternatives].map(normalizeAnswer).filter(Boolean);
  if (targets.includes(given)) return 'exact';
  if (lookAlikes.some((word) => normalizeAnswer(word) === given)) return 'wrong';
  return targets.some((target) => oneTypo(given, target)) ? 'typo' : 'wrong';
}

/**
 * Words a learner may confuse with the answer: the word family and every word in the card's
 * common mistakes ("affect, not effect"). Only answers one typo away are affected by them.
 */
export function lookAlikesOf(content: {
  family: readonly { term: string }[];
  mistakes: readonly string[];
}): string[] {
  const words = content.mistakes.flatMap((mistake) => normalizeAnswer(mistake).split(' '));
  return [...content.family.map((related) => related.term), ...words];
}

/** The grade for a typed answer: an exact match or one typo counts as Remembered. */
export function ratingForMatch(match: AnswerMatch): Rating {
  return match === 'wrong' ? Rating.Forgot : Rating.Remembered;
}

/** The grade for an AI-checked sentence: correct or a minor issue counts as Remembered. */
export function ratingForCheck(check: Pick<SentenceCheck, 'verdict'>): Rating {
  return check.verdict === 'wrong' ? Rating.Forgot : Rating.Remembered;
}
