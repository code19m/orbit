import type { FirebaseOptions } from 'firebase/app';

/** The project used with the local emulators; "demo-" projects never reach real services. */
export const EMULATOR_PROJECT = 'demo-orbit';

export interface DataConfig {
  firebase: FirebaseOptions;
  /** Connect to the local Auth and Firestore emulators (`pnpm emulators`). */
  emulators: boolean;
  /** reCAPTCHA Enterprise site key for App Check; null leaves App Check off. */
  recaptchaSiteKey: string | null;
  /**
   * A debug token registered in the App Check console. Read only in development (`DEV`);
   * a production build ignores it, because it lets any browser pass App Check.
   */
  appCheckDebugToken: string | null;
}

export type ConfigResult = { ok: true; config: DataConfig } | { ok: false; missing: string[] };

type Env = Record<string, string | boolean | undefined>;

const REQUIRED = [
  'VITE_FIREBASE_API_KEY',
  'VITE_FIREBASE_AUTH_DOMAIN',
  'VITE_FIREBASE_PROJECT_ID',
  'VITE_FIREBASE_APP_ID',
] as const;

const read = (env: Env, key: string): string => {
  const value = env[key];
  return typeof value === 'string' ? value.trim() : '';
};

/**
 * Reads the deployment's Firebase config from Vite's env (`.env.local`, see `.env.example`).
 * Reports missing values instead of throwing, so the app can show how to fix them.
 * A production build also needs the App Check site key, and never uses a debug token.
 */
export function readConfig(env: Env): ConfigResult {
  if (read(env, 'VITE_USE_EMULATORS') === 'true') {
    return {
      ok: true,
      config: {
        firebase: { apiKey: 'demo-key', authDomain: 'localhost', projectId: EMULATOR_PROJECT },
        emulators: true,
        recaptchaSiteKey: null,
        appCheckDebugToken: null,
      },
    };
  }
  const siteKey = read(env, 'VITE_RECAPTCHA_ENTERPRISE_SITE_KEY');
  const missing: string[] = REQUIRED.filter((key) => read(env, key) === '');
  if (env.PROD === true && siteKey === '') missing.push('VITE_RECAPTCHA_ENTERPRISE_SITE_KEY');
  if (missing.length > 0) return { ok: false, missing };
  return {
    ok: true,
    config: {
      firebase: {
        apiKey: read(env, 'VITE_FIREBASE_API_KEY'),
        authDomain: read(env, 'VITE_FIREBASE_AUTH_DOMAIN'),
        projectId: read(env, 'VITE_FIREBASE_PROJECT_ID'),
        appId: read(env, 'VITE_FIREBASE_APP_ID'),
      },
      emulators: false,
      recaptchaSiteKey: siteKey || null,
      appCheckDebugToken: env.DEV === true ? read(env, 'VITE_APPCHECK_DEBUG_TOKEN') || null : null,
    },
  };
}
