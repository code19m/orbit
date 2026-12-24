import { describe, expect, it } from 'vitest';
import { DEFAULT_SETTINGS, parseSettings } from './settings';

describe('parseSettings', () => {
  it.each([undefined, null, 'settings', 42])('uses the defaults for %s', (input) => {
    expect(parseSettings(input)).toEqual(DEFAULT_SETTINGS);
  });

  it('has the documented defaults', () => {
    expect(DEFAULT_SETTINGS).toEqual({
      translationLanguages: ['uz', 'ru'],
      aboutMe: '',
      retention: { recognize: 0.85, master: 0.92 },
      session: { newCards: 10 },
      accent: 'us',
      speechRate: 1,
      theme: 'system',
    });
  });

  it('keeps valid choices', () => {
    const chosen = {
      translationLanguages: ['ru'],
      aboutMe: 'Software developer in Tashkent.',
      retention: { recognize: 0.8, master: 0.95 },
      session: { newCards: 0 },
      accent: 'uk',
      speechRate: 0.8,
      theme: 'dark',
    };
    expect(parseSettings(chosen)).toEqual(chosen);
  });

  it('replaces only the invalid fields with their defaults', () => {
    const settings = parseSettings({
      translationLanguages: ['uz', 'uz'],
      retention: { recognize: 0.5, master: 0.95 },
      // Earlier versions stored a session length too.
      session: { minutes: 20, newCards: 5 },
      theme: 'blue',
    });
    expect(settings.translationLanguages).toEqual(['uz', 'ru']);
    expect(settings.retention).toEqual({ recognize: 0.85, master: 0.95 });
    expect(settings.session).toEqual({ newCards: 5 });
    expect(settings.theme).toBe('system');
  });

  it('replaces a damaged group as a whole', () => {
    const settings = parseSettings({ retention: 'high', session: null });
    expect(settings.retention).toEqual({ recognize: 0.85, master: 0.92 });
    expect(settings.session).toEqual({ newCards: 10 });
  });
});
