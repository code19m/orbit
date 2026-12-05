import { describe, expect, it } from 'vitest';
import { deployProblems, EMULATOR_PROJECT, readConfig } from './config';

const deployment = {
  VITE_FIREBASE_API_KEY: ' key ',
  VITE_FIREBASE_AUTH_DOMAIN: 'orbit.web.app',
  VITE_FIREBASE_PROJECT_ID: 'orbit-1',
  VITE_FIREBASE_APP_ID: '1:2:web:3',
  VITE_RECAPTCHA_ENTERPRISE_SITE_KEY: 'site',
};

describe('readConfig', () => {
  it('reads a deployment, trimmed, with App Check', () => {
    expect(readConfig({ ...deployment, PROD: true })).toEqual({
      ok: true,
      config: {
        firebase: {
          apiKey: 'key',
          authDomain: 'orbit.web.app',
          projectId: 'orbit-1',
          appId: '1:2:web:3',
        },
        emulators: false,
        recaptchaSiteKey: 'site',
        appCheckDebugToken: null,
      },
    });
  });

  it('names every missing value, and needs App Check only in production', () => {
    const {
      VITE_FIREBASE_APP_ID: _,
      VITE_RECAPTCHA_ENTERPRISE_SITE_KEY: __,
      ...partial
    } = deployment;
    expect(readConfig({ ...partial, PROD: true })).toEqual({
      ok: false,
      missing: ['VITE_FIREBASE_APP_ID', 'VITE_RECAPTCHA_ENTERPRISE_SITE_KEY'],
    });
    expect(
      readConfig({ ...deployment, VITE_RECAPTCHA_ENTERPRISE_SITE_KEY: '', PROD: false }),
    ).toMatchObject({
      ok: true,
      config: { recaptchaSiteKey: null },
    });
  });

  it('uses an App Check debug token in development, and never in a production build', () => {
    const withToken = { ...deployment, VITE_APPCHECK_DEBUG_TOKEN: 'debug-token' };
    expect(readConfig({ ...withToken, DEV: true, PROD: false })).toMatchObject({
      ok: true,
      config: { appCheckDebugToken: 'debug-token' },
    });
    expect(readConfig({ ...withToken, DEV: false, PROD: true })).toMatchObject({
      ok: true,
      config: { appCheckDebugToken: null },
    });
  });

  it('needs nothing else with the emulators, and never uses a real project', () => {
    expect(readConfig({ VITE_USE_EMULATORS: 'true', PROD: true })).toMatchObject({
      ok: true,
      config: { emulators: true, firebase: { projectId: EMULATOR_PROJECT } },
    });
  });
});

describe('deployProblems', () => {
  it('lets a complete deployment go live', () => {
    expect(
      deployProblems({ ...deployment, VITE_USE_EMULATORS: 'false', VITE_AI: 'firebase' }),
    ).toEqual([]);
  });

  it('names every empty value, and needs the App Check key in any build', () => {
    const {
      VITE_FIREBASE_PROJECT_ID: _,
      VITE_RECAPTCHA_ENTERPRISE_SITE_KEY: __,
      ...partial
    } = deployment;
    expect(deployProblems({ ...partial, VITE_FIREBASE_APP_ID: ' ', PROD: false })).toEqual([
      'VITE_FIREBASE_PROJECT_ID is empty.',
      'VITE_FIREBASE_APP_ID is empty.',
      'VITE_RECAPTCHA_ENTERPRISE_SITE_KEY is empty.',
    ]);
  });

  it('refuses the emulators, the fake AI and a debug token, though the app would start', () => {
    // The end-to-end env (.env.e2e): readConfig accepts it, so only this check stops it.
    const e2e = { ...deployment, VITE_USE_EMULATORS: 'true', VITE_AI: 'fake', PROD: true };
    expect(readConfig(e2e)).toMatchObject({ ok: true });
    expect(deployProblems(e2e)).toEqual([
      expect.stringContaining('VITE_USE_EMULATORS is true'),
      expect.stringContaining('VITE_AI is fake'),
    ]);
    expect(deployProblems({ ...deployment, VITE_APPCHECK_DEBUG_TOKEN: 'debug-token' })).toEqual([
      expect.stringContaining('VITE_APPCHECK_DEBUG_TOKEN is set'),
    ]);
  });

  it('refuses a build for another project than the one the deploy goes to', () => {
    expect(deployProblems(deployment, 'orbit-1')).toEqual([]);
    expect(deployProblems(deployment, 'orbit-2')).toEqual([
      'VITE_FIREBASE_PROJECT_ID is orbit-1, but this deploy goes to the project orbit-2. ' +
        'Fix .env.local, or choose the project with `pnpm exec firebase use`.',
    ]);
    // A build outside a deploy, as in CI, knows no target.
    expect(deployProblems(deployment, undefined)).toEqual([]);
  });
});
