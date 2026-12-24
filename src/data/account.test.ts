import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { type Account, rememberAccount, rememberedAccount } from './account';

const KIM: Account = { uid: 'u1', name: 'Kim', email: 'kim@example.com', photoUrl: null };

/** Local storage in memory. */
function storage(values = new Map<string, string>()) {
  return {
    values,
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => void values.set(key, value),
    removeItem: (key: string) => void values.delete(key),
  };
}

beforeEach(() => vi.stubGlobal('localStorage', storage()));
afterEach(() => vi.unstubAllGlobals());

describe('the remembered account', () => {
  it('is the last one signed in, until it signs out', () => {
    expect(rememberedAccount()).toBeNull();
    rememberAccount(KIM);
    expect(rememberedAccount()).toEqual(KIM);
    rememberAccount(null);
    expect(rememberedAccount()).toBeNull();
  });

  it.each([
    ['is not JSON', '{'],
    ['has no uid', JSON.stringify({ ...KIM, uid: '' })],
    ['has another shape', JSON.stringify({ uid: 'u1' })],
  ])('is none when what is stored %s', (_name, stored) => {
    vi.stubGlobal('localStorage', storage(new Map([['orbit:v1:account', stored]])));
    expect(rememberedAccount()).toBeNull();
  });

  it('is none when storage is blocked', () => {
    vi.stubGlobal('localStorage', {
      getItem: () => {
        throw new Error('blocked');
      },
      setItem: () => {
        throw new Error('blocked');
      },
    });
    rememberAccount(KIM);
    expect(rememberedAccount()).toBeNull();
  });
});
