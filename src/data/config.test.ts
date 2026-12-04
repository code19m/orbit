import { describe, expect, it } from 'vitest';
import { EMULATOR_PROJECT, readConfig } from './config';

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
