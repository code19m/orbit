import { describe, expect, it } from 'vitest';
import {
  editDistance,
  lookAlikesOf,
  matchAnswer,
  normalizeAnswer,
  ratingForCheck,
  ratingForMatch,
} from './answer';
import { Rating } from './model';

describe('normalizeAnswer', () => {
  it.each([
    ['  Regardless ', 'regardless'],
    ['Don’t  stop!', 'dont stop'],
    ['“well-known”', 'well known'],
    ['take   for\tgranted.', 'take for granted'],
    ['ＲＥＧＡＲＤ', 'regard'],
    // Uzbek keyboards type the modifier letters U+02BC and U+02BB as apostrophes.
    ['donʼt', 'dont'],
    ['oʻzbek', 'ozbek'],
  ])('%j → %j', (input, output) => {
    expect(normalizeAnswer(input)).toBe(output);
  });
});

describe('matchAnswer', () => {
  it('accepts the answer after normalisation', () => {
    expect(matchAnswer('Put off.', 'put off')).toBe('exact');
  });

  it('accepts an alternative answer', () => {
    expect(matchAnswer('regarded', 'regard', ['regarded', 'regards'])).toBe('exact');
  });

  it.each([
    ['substitution', 'meticalous'],
    ['missing letter', 'meticulos'],
    ['extra letter', 'meticullous'],
    ['swapped letters', 'meticuluos'],
  ])('allows one typo (%s) in a long answer', (_, answer) => {
    expect(matchAnswer(answer, 'meticulous')).toBe('typo');
  });

  it.each([
    ['a 5-letter word', 'lable', 'label', 'typo'],
    ['a 4-letter word', 'lsoe', 'lose', 'wrong'],
    ['a short word in a phrase', 'put on', 'put in', 'wrong'],
    ['a long word in a phrase', 'take for grantd', 'take for granted', 'typo'],
    ['one typo in each of two words', 'tkae for grantd', 'take for granted', 'wrong'],
    ['a missing word', 'take granted', 'take for granted', 'wrong'],
  ])('allows a typo only inside one word of 5+ letters: %s', (_, answer, expected, match) => {
    expect(matchAnswer(answer, expected)).toBe(match);
  });

  it('never accepts a known look-alike as a typo', () => {
    const lookAlikes = lookAlikesOf({
      family: [{ term: 'effective' }],
      mistakes: ['Do not confuse “effect” (noun) with “affect” (verb).'],
    });
    expect(matchAnswer('affect', 'effect', [], lookAlikes)).toBe('wrong');
    expect(matchAnswer('efect', 'effect', [], lookAlikes)).toBe('typo');
    expect(matchAnswer('effect', 'effect', [], lookAlikes)).toBe('exact');
  });

  it('rejects two typos, other words and empty answers', () => {
    expect(matchAnswer('meticalos', 'meticulous')).toBe('wrong');
    expect(matchAnswer('careful', 'meticulous')).toBe('wrong');
    expect(matchAnswer(' ?! ', 'meticulous')).toBe('wrong');
  });
});

describe('editDistance', () => {
  it('counts edits and adjacent swaps', () => {
    expect(editDistance('regard', 'regard', 2)).toBe(0);
    expect(editDistance('regard', 'rgeard', 2)).toBe(1);
    expect(editDistance('regard', 'regards', 2)).toBe(1);
    expect(editDistance('', 'ab', 2)).toBe(2);
  });

  it('stops early once the limit is passed', () => {
    expect(editDistance('a', 'abcd', 1)).toBe(2);
    expect(editDistance('abcd', 'wxyz', 1)).toBe(2);
  });
});

describe('ratings', () => {
  it('counts an exact match or a typo as Remembered', () => {
    expect(ratingForMatch('exact')).toBe(Rating.Remembered);
    expect(ratingForMatch('typo')).toBe(Rating.Remembered);
    expect(ratingForMatch('wrong')).toBe(Rating.Forgot);
  });

  it('counts a correct sentence or a minor issue as Remembered', () => {
    expect(ratingForCheck({ verdict: 'correct' })).toBe(Rating.Remembered);
    expect(ratingForCheck({ verdict: 'minor' })).toBe(Rating.Remembered);
    expect(ratingForCheck({ verdict: 'wrong' })).toBe(Rating.Forgot);
  });
});
