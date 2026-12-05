import { describe, expect, it } from 'vitest';
import { isAndroid } from './android';

const CHROME_ANDROID =
  'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/139.0.0.0 Mobile Safari/537.36';
const CHROME_MAC =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/139.0.0.0 Safari/537.36';
const FIREFOX_ANDROID = 'Mozilla/5.0 (Android 14; Mobile; rv:140.0) Gecko/140.0 Firefox/140.0';
const SAFARI_IPHONE =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Mobile/15E148 Safari/604.1';

const browser = (userAgent: string, platform?: string) => ({
  navigator: { userAgent, userAgentData: platform === undefined ? undefined : { platform } },
});

describe('isAndroid', () => {
  it('reads the platform from the client hints where the browser gives them', () => {
    expect(isAndroid(browser(CHROME_ANDROID, 'Android'))).toBe(true);
    expect(isAndroid(browser(CHROME_MAC, 'macOS'))).toBe(false);
    // Where both are there, the hints win over the user agent string.
    expect(isAndroid(browser(CHROME_ANDROID, 'Windows'))).toBe(false);
    expect(isAndroid(browser(CHROME_MAC, 'Android'))).toBe(true);
  });

  it('reads the user agent string where there are no hints, or their platform is empty', () => {
    expect(isAndroid(browser(FIREFOX_ANDROID))).toBe(true);
    expect(isAndroid(browser(CHROME_ANDROID, ''))).toBe(true);
    expect(isAndroid(browser(SAFARI_IPHONE))).toBe(false);
    expect(isAndroid(browser(CHROME_MAC, ''))).toBe(false);
  });
});
