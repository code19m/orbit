import { afterEach, beforeEach, expect } from 'vitest';

/**
 * Fails each test of the calling file or `describe` block when Solid's dev build warns that a
 * reactive value was read where it cannot update (STRICT_READ_UNTRACKED), such as in an effect
 * callback or a component body. It wraps `console.warn` by hand, so a test file that restores
 * its mocks after each test does not clear what it saw.
 */
export function failOnStrictReads(): void {
  let original: typeof console.warn;
  let strictReads: string[] = [];
  beforeEach(() => {
    original = console.warn;
    strictReads = [];
    console.warn = (...args: unknown[]) => {
      const message = String(args[0]);
      if (message.includes('STRICT_READ')) strictReads.push(message.split('\n')[0] ?? message);
      original(...args);
    };
  });
  afterEach(() => {
    console.warn = original;
    expect(strictReads).toEqual([]);
  });
}
