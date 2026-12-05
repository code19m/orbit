import { describe, expect, it } from 'vitest';
import { deviceKind } from './device';

const screenWith = (coarse: boolean) => ({
  matchMedia: (query: string) => ({ matches: coarse && query === '(pointer: coarse)' }),
});

describe('deviceKind', () => {
  it('tells a touch device from one with a mouse or trackpad', () => {
    expect(deviceKind(screenWith(true))).toBe('mobile');
    expect(deviceKind(screenWith(false))).toBe('desktop');
  });
});
