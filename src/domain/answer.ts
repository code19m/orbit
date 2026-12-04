import type { SentenceCheck } from './content';
import { Rating } from './model';

/**
 * Grading of typed and spoken answers (learning-model.md §6, §10).
 * A typed answer matches after normalisation; answers of 5 or more letters may have one typo.
 */

/** Answers with at least this many letters may have one typo. */
export const TYPO_MIN_LETTERS = 5;

export type AnswerMatch = 'exact' | 'typo' | 'wrong';

/** Lower case, straight quotes, no punctuation, single spaces. "Don’t  stop!" → "dont stop". */
export function normalizeAnswer(text: string): string {
  return text
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[‐-―-]/g, ' ')
    .replace(/[\p{P}\p{S}]/gu, '')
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

function letterCount(text: string): number {
  return text.replace(/\s/g, '').length;
}

/** Compares an answer with the expected answer and its accepted alternatives. */
export function matchAnswer(
  answer: string,
  expected: string,
  alternatives: readonly string[] = [],
): AnswerMatch {
  const given = normalizeAnswer(answer);
  if (given === '') return 'wrong';
  const targets = [expected, ...alternatives].map(normalizeAnswer).filter(Boolean);
  if (targets.includes(given)) return 'exact';
  const closeEnough = targets.some(
    (target) => letterCount(target) >= TYPO_MIN_LETTERS && editDistance(given, target, 1) <= 1,
  );
  return closeEnough ? 'typo' : 'wrong';
}

/** The grade for a typed answer: an exact match or one typo counts as Remembered. */
export function ratingForMatch(match: AnswerMatch): Rating {
  return match === 'wrong' ? Rating.Forgot : Rating.Remembered;
}

/** The grade for an AI-checked sentence: correct or a minor issue counts as Remembered. */
export function ratingForCheck(check: Pick<SentenceCheck, 'verdict'>): Rating {
  return check.verdict === 'wrong' ? Rating.Forgot : Rating.Remembered;
}
