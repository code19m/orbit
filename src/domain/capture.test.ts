import { describe, expect, it } from 'vitest';
import {
  checkCapture,
  cleanText,
  fromShare,
  PASTE_MANY_MAX,
  splitLines,
  unsavedLines,
} from './capture';
import { LIMITS } from './model';

describe('cleanText', () => {
  it('trims, joins spaces and keeps at most one empty line', () => {
    expect(cleanText('  take \t for  granted \r\n\r\n\r\n\nNote  ')).toBe(
      'take for granted\n\nNote',
    );
  });
});

describe('checkCapture', () => {
  it('returns the cleaned text', () => {
    expect(checkCapture(' meticulous ')).toEqual({ ok: true, text: 'meticulous' });
  });

  it('refuses empty and too long text', () => {
    expect(checkCapture(' \n ')).toEqual({ ok: false, reason: 'empty' });
    expect(checkCapture('a'.repeat(LIMITS.itemText + 1))).toEqual({
      ok: false,
      reason: 'too-long',
    });
  });
});

describe('splitLines', () => {
  it('makes one item per line without list markers, blanks or duplicates', () => {
    const pasted = [
      '1. Why is a model API considered stateless?',
      '  - What is a KV cache?',
      '\t* What is attention?',
      '',
      '• What is a KV cache?',
      'Q2: How does batching work?',
      '3) Self-attention',
      'a'.repeat(LIMITS.itemText + 1),
    ].join('\n');
    expect(splitLines(pasted)).toEqual([
      'Why is a model API considered stateless?',
      'What is a KV cache?',
      'What is attention?',
      'How does batching work?',
      'Self-attention',
    ]);
  });

  it(`stops at ${PASTE_MANY_MAX} items`, () => {
    const pasted = Array.from({ length: PASTE_MANY_MAX + 5 }, (_, i) => `word ${i}`).join('\n');
    expect(splitLines(pasted)).toHaveLength(PASTE_MANY_MAX);
  });
});

describe('unsavedLines', () => {
  it('keeps the lines that were not saved, as they were typed', () => {
    const tooLong = 'a'.repeat(LIMITS.itemText + 1);
    const pasted = [
      '- put off',
      '',
      '2. Take for granted',
      'PUT OFF',
      '  regardless',
      tooLong,
    ].join('\r\n');
    const saved = splitLines(pasted).slice(0, 1);
    expect(saved).toEqual(['put off']);
    // The saved line and its repeat go; the blank line goes; the rest stays untouched.
    expect(unsavedLines(pasted, saved)).toBe(
      ['2. Take for granted', '  regardless', tooLong].join('\n'),
    );
    expect(unsavedLines(pasted, splitLines(pasted))).toBe(tooLong);
  });
});

describe('fromShare', () => {
  it('keeps selected text and uses the link as the source', () => {
    expect(
      fromShare({ title: 'Article', text: 'regardless of the rain', url: 'https://ex.com/a' }),
    ).toEqual({ text: 'regardless of the rain', source: 'https://ex.com/a' });
  });

  it('takes the link out of the text when the app puts it there', () => {
    expect(fromShare({ text: '"put off" https://ex.com/b' })).toEqual({
      text: '"put off"',
      source: 'https://ex.com/b',
    });
  });

  it.each([
    ['Look at this: https://ex.com/a.', 'Look at this:', 'https://ex.com/a'],
    ['(see https://ex.com/a)', '(see', 'https://ex.com/a'],
    [
      'Sets: https://en.wikipedia.org/wiki/Set_(mathematics).',
      'Sets:',
      'https://en.wikipedia.org/wiki/Set_(mathematics)',
    ],
  ])('leaves sentence punctuation out of a link in the text: %j', (text, body, source) => {
    expect(fromShare({ text })).toEqual({ text: body, source });
  });

  it('uses the title when only a page was shared', () => {
    expect(fromShare({ title: 'KV cache explained', text: 'https://ex.com/c' })).toEqual({
      text: 'KV cache explained',
      source: 'https://ex.com/c',
    });
  });

  it('uses the title as the source when there is no link', () => {
    expect(fromShare({ title: 'Book', text: 'meticulous' })).toEqual({
      text: 'meticulous',
      source: 'Book',
    });
    expect(fromShare({ title: 'meticulous' })).toEqual({ text: 'meticulous' });
  });

  it('keeps a bare link, and returns null when nothing was shared', () => {
    expect(fromShare({ url: 'https://ex.com/d' })).toEqual({ text: 'https://ex.com/d' });
    expect(fromShare({ title: ' ', text: '' })).toBeNull();
  });
});
