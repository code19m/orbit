import { afterEach, beforeEach, expect } from 'vitest';

/**
 * Fails each test of the calling file or `describe` block when Solid's dev build warns that a
 * reactive value was read where it cannot update (STRICT_READ_UNTRACKED), such as in an effect
 * callback or a component body. It wraps `console.warn` by hand, so a test file that restores
 * its mocks after each test does not clear what it saw. Each test's wrapper keeps the
 * `console.warn` it replaced, so a wrapper that a mock restore puts back never calls itself.
 */
export function failOnStrictReads(): void {
  let finish: (() => string[]) | undefined;
  beforeEach(() => {
    const warn = console.warn;
    const strictReads: string[] = [];
    console.warn = (...args: unknown[]) => {
      const message = String(args[0]);
      if (message.includes('STRICT_READ')) strictReads.push(message.split('\n')[0] ?? message);
      warn(...args);
    };
    finish = () => {
      console.warn = warn;
      return strictReads;
    };
  });
  afterEach(() => {
    const strictReads = finish?.() ?? [];
    finish = undefined;
    expect(strictReads).toEqual([]);
  });
}
