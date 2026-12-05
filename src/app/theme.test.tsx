import { readFileSync } from 'node:fs';
import { createRoot, createSignal, flush } from 'solid-js';
import { describe, expect, it } from 'vitest';
import type { Settings } from '~/domain/settings';
import { applyTheme, followTheme, THEME_KEY } from './theme';

class MemoryStorage {
  readonly items = new Map<string, string>();
  setItem(key: string, value: string) {
    this.items.set(key, value);
  }
  removeItem(key: string) {
    this.items.delete(key);
  }
}

describe('applyTheme', () => {
  it('forces light or dark, and remembers it for the next start before settings arrive', () => {
    const root = document.createElement('html');
    const storage = new MemoryStorage();

    applyTheme('dark', root, storage);

    expect(root.dataset.theme).toBe('dark');
    expect(storage.items.get(THEME_KEY)).toBe('dark');
  });

  it('uses the key index.html reads before the first paint', () => {
    // Vitest runs from the project root.
    const html = readFileSync('index.html', 'utf8');

    expect(html).toContain(`localStorage.getItem('${THEME_KEY}')`);
  });

  it('follows the device again for "system"', () => {
    const root = document.createElement('html');
    const storage = new MemoryStorage();
    applyTheme('light', root, storage);

    applyTheme('system', root, storage);

    expect(root.dataset.theme).toBeUndefined();
    expect(storage.items.has(THEME_KEY)).toBe(false);
  });

  it('still applies the theme when storage refuses the write', () => {
    const root = document.createElement('html');
    const full = {
      setItem: () => {
        throw new DOMException('Full', 'QuotaExceededError');
      },
      removeItem: () => {},
    };

    applyTheme('dark', root, full);

    expect(root.dataset.theme).toBe('dark');
  });
});

describe('followTheme', () => {
  function follow(stored: Settings['theme']) {
    const applied: Settings['theme'][] = [];
    const [shown, setShown] = createSignal<Settings['theme']>();
    const [settings, setSettings] = createSignal(stored);
    createRoot(() => followTheme(shown, settings, (theme) => applied.push(theme)));
    flush();
    const step = (change: () => void) => {
      change();
      flush();
    };
    return {
      applied,
      show: (theme?: Settings['theme']) => step(() => setShown(theme)),
      store: (theme: Settings['theme']) => step(() => setSettings(theme)),
    };
  }

  it('applies a shown theme at once, and once, as the stored settings catch up', () => {
    const { applied, show, store } = follow('system');
    expect(applied).toEqual(['system']);

    show('dark');
    expect(applied).toEqual(['system', 'dark']);

    store('dark');
    show(undefined);
    expect(applied).toEqual(['system', 'dark']);
  });

  it('applies the stored theme again once nothing is shown ahead of it', () => {
    const { applied, show, store } = follow('light');

    show('dark');
    show(undefined);
    expect(applied).toEqual(['light', 'dark', 'light']);

    store('system');
    expect(applied).toEqual(['light', 'dark', 'light', 'system']);
  });
});
