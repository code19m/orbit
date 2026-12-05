import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { failOnStrictReads } from './strict-reads';

describe('failOnStrictReads', () => {
  // Quiet: the warnings below are this test's own.
  const real = console.warn;
  beforeAll(() => {
    console.warn = () => {};
  });
  afterAll(() => {
    console.warn = real;
  });
  // As in the Settings tests: the file restores its mocks after each test, and that runs after
  // the guard's own clean-up, so it puts back the console.warn the spy replaced.
  afterEach(() => {
    vi.restoreAllMocks();
  });
  failOnStrictReads();

  it('lets a test spy on console.warn', () => {
    const spy = vi.spyOn(console, 'warn');
    console.warn('first');
    expect(spy).toHaveBeenCalledWith('first');
  });

  it('still warns in the next test', () => {
    expect(() => console.warn('second')).not.toThrow();
  });
});
