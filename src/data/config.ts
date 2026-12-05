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

/** The web config every deployment sets in `.env.local` (see `.env.example`). */
const REQUIRED = [
  'VITE_FIREBASE_API_KEY',
  'VITE_FIREBASE_AUTH_DOMAIN',
  'VITE_FIREBASE_PROJECT_ID',
  'VITE_FIREBASE_APP_ID',
] as const;

/** App Check's site key: optional in development, required in a production build. */
const SITE_KEY = 'VITE_RECAPTCHA_ENTERPRISE_SITE_KEY';

const read = (env: Env, key: string): string => {
  const value = env[key];
  return typeof value === 'string' ? value.trim() : '';
};

/** The required values that are empty, in the order of `.env.example`. */
function missingValues(env: Env, production: boolean): string[] {
  const missing: string[] = REQUIRED.filter((key) => read(env, key) === '');
  if (production && read(env, SITE_KEY) === '') missing.push(SITE_KEY);
  return missing;
}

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
  const missing = missingValues(env, env.PROD === true);
  if (missing.length > 0) return { ok: false, missing };
  const siteKey = read(env, SITE_KEY);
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

/**
 * Why a build made with this env must not go live; empty when it may. Every Hosting deploy
 * checks it on a fresh build (firebase.json "predeploy", vite.config.ts, scripts/check-deploy.mjs),
 * so a copy that would show "Orbit is not set up yet.", use the emulators or the fake AI
 * (`VITE_AI`, read in app/SignedIn.tsx), carry an App Check debug token, or talk to another
 * Firebase project than the one it is deployed to never ships. `deployTarget` is that project's
 * id, when known.
 */
export function deployProblems(env: Env, deployTarget?: string): string[] {
  const problems = missingValues(env, true).map((key) => `${key} is empty.`);
  if (read(env, 'VITE_USE_EMULATORS') === 'true') {
    problems.push('VITE_USE_EMULATORS is true: the app would use the local emulators.');
  }
  if (read(env, 'VITE_AI') === 'fake') {
    problems.push('VITE_AI is fake: the app would use the test AI instead of Gemini.');
  }
  // Vite copies every VITE_ value into the build, even one the app does not read.
  if (read(env, 'VITE_APPCHECK_DEBUG_TOKEN') !== '') {
    problems.push(
      'VITE_APPCHECK_DEBUG_TOKEN is set: anyone could read it from the app and pass App Check. ' +
        'Keep it in .env.development.local only.',
    );
  }
  const projectId = read(env, 'VITE_FIREBASE_PROJECT_ID');
  const target = deployTarget?.trim() ?? '';
  if (projectId !== '' && target !== '' && projectId !== target) {
    problems.push(
      `VITE_FIREBASE_PROJECT_ID is ${projectId}, but this deploy goes to the project ${target}. ` +
        'Fix .env.local, or choose the project with `pnpm exec firebase use`.',
    );
  }
  return problems;
}
