import { describe, expect, it } from 'vitest';
import { isCodeFailure, watchCode } from './code';

describe('watchCode', () => {
  it('tells code that did not load from any other failure', () => {
    let tell = (_event: { payload: Error }) => {};
    watchCode({
      addEventListener: (_type, listener) => {
        tell = listener;
      },
    });
    const failure = new TypeError('Failed to fetch dynamically imported module');
    expect(isCodeFailure(failure)).toBe(false);

    tell({ payload: failure });
    expect(isCodeFailure(failure)).toBe(true);
    expect(isCodeFailure(new TypeError(failure.message))).toBe(false);
    expect(isCodeFailure(undefined)).toBe(false);
  });
});
