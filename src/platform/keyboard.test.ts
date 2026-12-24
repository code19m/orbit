import { describe, expect, it } from 'vitest';
import { commandKey } from './keyboard';

const device = (userAgent: string, platform?: string) => ({
  navigator: { userAgent, userAgentData: platform === undefined ? undefined : { platform } },
});

describe('commandKey', () => {
  it('follows the platform that Chromium names', () => {
    expect(commandKey(device('', 'macOS'))).toBe('⌘');
    expect(commandKey(device('', 'Windows'))).toBe('Ctrl');
    // Chrome on a Mac that pretends to be another device: the platform counts.
    expect(commandKey(device('Mozilla/5.0 (Macintosh)', 'Android'))).toBe('Ctrl');
  });

  it('reads the user agent where there is no platform', () => {
    const safari = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15';
    expect(commandKey(device(safari))).toBe('⌘');
    expect(commandKey(device('Mozilla/5.0 (X11; Linux x86_64; rv:140.0)'))).toBe('Ctrl');
    expect(commandKey(device('Mozilla/5.0 (Windows NT 10.0)', ''))).toBe('Ctrl');
  });
});
