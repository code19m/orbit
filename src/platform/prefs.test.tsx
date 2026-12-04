// A .tsx test so it runs in the dom project, which loads Solid's browser build, as the app does:
// a signal write shows after flush(). The node project loads Solid's server build, where a signal
// read shows a write at once and only memos and effects do not update.
import { createRoot, flush } from 'solid-js';
import { describe, expect, it } from 'vitest';
import { FakeEventSource } from '~/test/fake-events';
import { createDevicePrefs } from './prefs';

/** The stored format. Changing it loses every saved choice, so it changes only with a new version. */
const KEY = 'orbit:v1:voices';

type TestStorage = Pick<Storage, 'getItem' | 'setItem'>;

class MemoryStorage implements TestStorage {
  readonly items = new Map<string, string>();

  getItem(key: string) {
    return this.items.get(key) ?? null;
  }
  setItem(key: string, value: string) {
    this.items.set(key, value);
  }
}

class FakeWindow extends FakeEventSource<{ storage: { key: string | null } }> {
  constructor(readonly localStorage: TestStorage = new MemoryStorage()) {
    super();
  }
}

/** Safari with cookies blocked: reading `window.localStorage` itself throws. */
class BlockedWindow extends FakeEventSource<{ storage: { key: string | null } }> {
  get localStorage(): TestStorage {
    throw new DOMException('Storage is disabled.', 'SecurityError');
  }
}

function storageHolding(raw: string) {
  const storage = new MemoryStorage();
  storage.setItem(KEY, raw);
  return storage;
}

describe('createDevicePrefs', () => {
  it('keeps the voice per accent for the next visit, and can go back to the default', () => {
    const storage = new MemoryStorage();
    const prefs = createDevicePrefs(new FakeWindow(storage));

    // Two changes in one tick: the second must not drop the first.
    prefs.setVoice('uk', 'daniel');
    prefs.setVoice('us', 'samantha');
    flush();
    expect(prefs.voices()).toEqual({ us: 'samantha', uk: 'daniel' });
    expect(createDevicePrefs(new FakeWindow(storage)).voices()).toEqual({
      us: 'samantha',
      uk: 'daniel',
    });

    prefs.setVoice('uk', undefined);
    expect(createDevicePrefs(new FakeWindow(storage)).voices()).toEqual({
      us: 'samantha',
      uk: undefined,
    });
  });

  it.each([
    { storage: 'is blocked', win: () => new BlockedWindow() },
    {
      storage: 'refuses reads and writes',
      win: () =>
        new FakeWindow({
          getItem: () => {
            throw new DOMException('Denied.', 'SecurityError');
          },
          setItem: () => {
            throw new DOMException('Full.', 'QuotaExceededError');
          },
        }),
    },
    { storage: 'holds bad JSON', win: () => new FakeWindow(storageHolding('{not json')) },
    {
      storage: 'holds the wrong shape',
      win: () => new FakeWindow(storageHolding('{"us":5,"uk":""}')),
    },
  ])('uses defaults and still takes a choice when storage $storage', ({ win }) => {
    const prefs = createDevicePrefs(win());
    expect(prefs.voices()).toEqual({ us: undefined, uk: undefined });

    prefs.setVoice('us', 'samantha');
    flush();
    expect(prefs.voices().us).toBe('samantha');
  });

  it('follows changes made in another tab', () => {
    const storage = new MemoryStorage();
    const win = new FakeWindow(storage);
    const prefs = createDevicePrefs(win);

    storage.setItem(KEY, JSON.stringify({ uk: 'daniel' }));
    win.emit('storage', { key: KEY });
    flush();
    expect(prefs.voices().uk).toBe('daniel');

    // localStorage.clear() in another tab arrives with a null key.
    storage.items.clear();
    win.emit('storage', { key: null });
    flush();
    expect(prefs.voices().uk).toBeUndefined();
  });

  it('stops following other tabs when its owner is disposed', () => {
    const win = new FakeWindow();
    const dispose = createRoot((dispose) => {
      createDevicePrefs(win);
      return dispose;
    });
    expect(win.listenerCount).toBe(1);

    dispose();
    expect(win.listenerCount).toBe(0);
  });
});
