import { describe, expect, it } from 'vitest';
import { isDirectAppLaunch, type LaunchWindow } from './launch';

/** A window in one display mode, opened from `referrer` ('' for none). */
const opened = (mode: string, referrer = ''): LaunchWindow => ({
  matchMedia: (query: string) => ({ matches: query === `(display-mode: ${mode})` }),
  document: { referrer },
});

describe('isDirectAppLaunch', () => {
  it('is true for the installed app with no referrer, as an Android share opens it', () => {
    expect(isDirectAppLaunch(opened('standalone'))).toBe(true);
    expect(isDirectAppLaunch(opened('minimal-ui'))).toBe(true);
  });

  it('is false in a browser tab, also one the learner made full screen', () => {
    expect(isDirectAppLaunch(opened('browser'))).toBe(false);
    expect(isDirectAppLaunch(opened('fullscreen'))).toBe(false);
  });

  it('is false when a page linked here, also in the installed app', () => {
    expect(isDirectAppLaunch(opened('standalone', 'https://elsewhere.example/'))).toBe(false);
  });
});
