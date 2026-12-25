import { afterEach, describe, expect, it, vi } from 'vitest';
import { hasRelaxedSimd, isVoiceSupported } from './support';

/** A browser with all of it. */
const browser = {
  navigator: { mediaDevices: { getUserMedia: () => {} } },
  AudioWorkletNode: {},
  caches: {},
  DecompressionStream: {},
  AbortSignal: { any: () => {} },
  WebAssembly: {},
};
const isSupported = (win: object) => isVoiceSupported(win as typeof globalThis);

describe('isVoiceSupported', () => {
  afterEach(() => vi.restoreAllMocks());

  it('needs a microphone, a place for the models and WebAssembly', () => {
    expect(isSupported(browser)).toBe(true);
    expect(isSupported({ ...browser, navigator: {} })).toBe(false);
    const others = Object.keys(browser).filter((part) => part !== 'navigator');
    expect(others).toHaveLength(5);
    for (const part of others) {
      const { [part as keyof typeof browser]: _, ...rest } = browser;
      expect(isSupported(rest), part).toBe(false);
    }
  });

  it('needs the instructions that the engine is made of', () => {
    vi.spyOn(WebAssembly, 'validate').mockReturnValue(false);
    expect(isSupported(browser)).toBe(false);
    expect(hasRelaxedSimd()).toBe(false);
  });

  it('knows a browser that has the faster ones too', () => {
    // Node has them.
    expect(hasRelaxedSimd()).toBe(true);
  });
});
