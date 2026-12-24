// A .tsx test so it runs in the dom project: App Check adds a script to the page. It runs
// against the real package, because the fix depends on how that asks for the script.
import { deleteApp, type FirebaseApp, initializeApp } from 'firebase/app';
import {
  getLimitedUseToken,
  initializeAppCheck,
  ReCaptchaEnterpriseProvider,
} from 'firebase/app-check';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { startAppCheck } from './app-check';

const SITE_KEY = 'site-key';
let app: FirebaseApp;

beforeEach(() => {
  vi.useFakeTimers();
  // Google's answer to a reCAPTCHA token.
  const body = { token: 'app-check-token', ttl: '3600s' };
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => Response.json(body)),
  );
  app = initializeApp({ apiKey: 'key', appId: '1:2:web:3', projectId: 'demo-orbit' });
});

afterEach(async () => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  document.head.replaceChildren();
  await deleteApp(app);
});

const scripts = () => [...document.querySelectorAll('script')];
const fail = () => scripts()[0]?.dispatchEvent(new Event('error'));

/** The script loads, and gives the page `grecaptcha`. */
function load() {
  let passed = () => {};
  vi.stubGlobal('grecaptcha', {
    enterprise: {
      ready: (run: () => void) => run(),
      render: (_place: string, options: { callback: () => void }) => {
        passed = options.callback;
        return 0;
      },
      execute: async () => {
        passed();
        return 'recaptcha-token';
      },
    },
  });
  scripts()[0]?.dispatchEvent(new Event('load'));
}

/** Asks for a token as an AI request does. */
function askForToken() {
  // The same options give the App Check that is running.
  const appCheck = initializeAppCheck(app, {
    provider: new ReCaptchaEnterpriseProvider(SITE_KEY),
    isTokenAutoRefreshEnabled: true,
  });
  const answered = vi.fn();
  void getLimitedUseToken(appCheck).then(({ token }) => answered(token));
  return answered;
}

it('gives a token after a start without a connection, once the browser finds a network', async () => {
  startAppCheck(app, SITE_KEY, null);
  const [first] = scripts();
  expect(first?.src).toContain('/recaptcha/enterprise.js');
  const answered = askForToken();
  fail();
  await vi.advanceTimersByTimeAsync(1_000);
  expect(scripts()).toEqual([first]);

  window.dispatchEvent(new Event('online'));
  // A new element, as the browser asks once for each.
  expect(scripts()).toHaveLength(1);
  expect(scripts()[0]).not.toBe(first);
  expect(scripts()[0]?.src).toBe(first?.src);
  expect(answered).not.toHaveBeenCalled();

  load();
  await vi.advanceTimersByTimeAsync(0);
  expect(answered).toHaveBeenCalledExactlyOnceWith('app-check-token');
});

it('asks for the script again after a pause too, less and less often', async () => {
  startAppCheck(app, SITE_KEY, null);
  for (const pause of [5_000, 30_000, 120_000, 120_000]) {
    const before = scripts()[0];
    fail();
    await vi.advanceTimersByTimeAsync(pause - 1);
    expect(scripts()).toEqual([before]);
    await vi.advanceTimersByTimeAsync(1);
    expect(scripts()[0]).not.toBe(before);
  }
  const answered = askForToken();
  load();
  await vi.advanceTimersByTimeAsync(0);
  expect(answered).toHaveBeenCalledOnce();

  // It is there now: nothing asks for it again.
  const loaded = scripts()[0];
  window.dispatchEvent(new Event('online'));
  await vi.advanceTimersByTimeAsync(300_000);
  expect(scripts()).toEqual([loaded]);
});
