import { describe, expect, it } from 'vitest';
import { cutText } from './text';

describe('cutText', () => {
  it('keeps text within the limit', () => {
    expect(cutText('regard', 6)).toBe('regard');
  });

  it('cuts longer text to the limit', () => {
    expect(cutText('regardless', 6)).toBe('regard');
  });

  it('never keeps half of a character such as an emoji', () => {
    // '🙂' is two code units; a cut after the first would leave a lone surrogate.
    expect(cutText('ab🙂', 3)).toBe('ab');
    expect(cutText('ab🙂c', 4)).toBe('ab🙂');
  });
});
