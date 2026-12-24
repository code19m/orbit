import { type FirebaseApp, initializeApp } from 'firebase/app';
import { initializeAppCheck, ReCaptchaEnterpriseProvider } from 'firebase/app-check';
import {
  type Auth,
  browserLocalPersistence,
  browserPopupRedirectResolver,
  connectAuthEmulator,
  indexedDBLocalPersistence,
  initializeAuth,
} from 'firebase/auth';
import {
  connectFirestoreEmulator,
  type Firestore,
  initializeFirestore,
  memoryLocalCache,
} from 'firebase/firestore';
import { createDeviceStore, type DeviceStore } from '~/platform';
import type { DataConfig } from './config';

export interface Services {
  app: FirebaseApp;
  auth: Auth;
  db: Firestore;
  /** What this device keeps of the learner's data between visits (copies.ts). */
  device: DeviceStore;
}

/** The emulator ports in firebase.json. */
const EMULATOR_HOST = '127.0.0.1';
const AUTH_EMULATOR_PORT = 9099;
const FIRESTORE_EMULATOR_PORT = 8080;

let services: Services | undefined;

/**
 * Starts Firebase once. App Check comes first, so every later request carries its token;
 * `ai/` reaches the same default app through `getAI()`.
 *
 * `returning` is true on a device that remembers its account (account.ts). Auth given a popup
 * resolver loads Google's sign-in frame on phones and in Safari before it restores the session,
 * on every start, which costs several round trips. A returning learner is signed in and needs no
 * popup. For anyone else the sign-in screen comes next, and the frame has to be ready before the
 * tap, or the browser blocks the popup.
 */
export function connect(config: DataConfig, returning: boolean): Services {
  if (services) return services;
  const app = initializeApp(config.firebase);

  if (!config.emulators && config.recaptchaSiteKey) {
    if (config.appCheckDebugToken) {
      // Read by App Check during initialisation, only when a debug token is configured.
      (self as { FIREBASE_APPCHECK_DEBUG_TOKEN?: string }).FIREBASE_APPCHECK_DEBUG_TOKEN =
        config.appCheckDebugToken;
    }
    initializeAppCheck(app, {
      provider: new ReCaptchaEnterpriseProvider(config.recaptchaSiteKey),
      isTokenAutoRefreshEnabled: true,
    });
  }

  const auth = initializeAuth(app, {
    persistence: [indexedDBLocalPersistence, browserLocalPersistence],
    ...(returning ? {} : { popupRedirectResolver: browserPopupRedirectResolver }),
  });
  // Memory cache only (ADR 0008): what the device keeps between visits is copies.ts's. Optional
  // fields that are absent in the domain's types may be `undefined`; Firestore leaves them out.
  const db = initializeFirestore(app, {
    localCache: memoryLocalCache(),
    ignoreUndefinedProperties: true,
  });

  if (config.emulators) {
    connectAuthEmulator(auth, `http://${EMULATOR_HOST}:${AUTH_EMULATOR_PORT}`, {
      disableWarnings: true,
    });
    connectFirestoreEmulator(db, EMULATOR_HOST, FIRESTORE_EMULATOR_PORT);
  }

  services = { app, auth, db, device: createDeviceStore('orbit') };
  return services;
}
