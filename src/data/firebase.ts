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
import type { DataConfig } from './config';

export interface Services {
  app: FirebaseApp;
  auth: Auth;
  db: Firestore;
}

/** The emulator ports in firebase.json. */
const EMULATOR_HOST = '127.0.0.1';
const AUTH_EMULATOR_PORT = 9099;
const FIRESTORE_EMULATOR_PORT = 8080;

let services: Services | undefined;

/**
 * Starts Firebase once. App Check comes first, so every later request carries its token;
 * `ai/` reaches the same default app through `getAI()`.
 */
export function connect(config: DataConfig): Services {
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
    popupRedirectResolver: browserPopupRedirectResolver,
  });
  // Online only (ADR 0008): memory cache, nothing kept on the device. Optional fields that are
  // absent in the domain's types may be `undefined`; Firestore leaves them out.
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

  services = { app, auth, db };
  return services;
}
