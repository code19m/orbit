import type { FirebaseApp } from 'firebase/app';
import { initializeAppCheck, ReCaptchaEnterpriseProvider } from 'firebase/app-check';
import { insistOnScript } from '~/platform';

/**
 * Starts App Check: every later request of Firebase carries its token. `debugToken` stands in
 * for reCAPTCHA in development (config.ts).
 *
 * App Check adds Google's reCAPTCHA script to the page, and does nothing when that does not
 * load: after a start without a connection every request for a new token would wait until the
 * page is loaded again. So the script is asked for until it is there.
 */
export function startAppCheck(app: FirebaseApp, siteKey: string, debugToken: string | null): void {
  if (debugToken) {
    // Read by App Check during initialisation, only when a debug token is configured.
    (self as { FIREBASE_APPCHECK_DEBUG_TOKEN?: string }).FIREBASE_APPCHECK_DEBUG_TOKEN = debugToken;
  }
  initializeAppCheck(app, {
    provider: new ReCaptchaEnterpriseProvider(siteKey),
    isTokenAutoRefreshEnabled: true,
  });
  const script = document.querySelector<HTMLScriptElement>('script[src*="/recaptcha/"]');
  if (script) insistOnScript(script);
}
