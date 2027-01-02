// The one place Firebase is initialized. Other adapters take the handles from here.

import { initializeApp, getApps, getApp, type FirebaseApp } from 'firebase/app';
import { initializeAppCheck, ReCaptchaEnterpriseProvider } from 'firebase/app-check';
import {
  browserLocalPersistence,
  connectAuthEmulator,
  indexedDBLocalPersistence,
  initializeAuth,
  inMemoryPersistence,
  type Auth,
} from 'firebase/auth';
import { connectFirestoreEmulator, initializeFirestore, type Firestore } from 'firebase/firestore';

export interface FirebaseConfig {
  apiKey: string;
  authDomain: string;
  projectId: string;
  storageBucket?: string;
  messagingSenderId?: string;
  appId?: string;
}

export interface FirebaseHandles {
  app: FirebaseApp;
  auth: Auth;
  db: Firestore;
}

export interface FirebaseOptions {
  name?: string; // a separate app instance, so tests can run a host and guests side by side
  emulators?: boolean;
  persistence?: 'browser' | 'memory';
  appCheckSiteKey?: string; // reCAPTCHA Enterprise; left out, App Check stays off
}

export const EMULATOR_CONFIG: FirebaseConfig = {
  apiKey: 'demo-key',
  authDomain: 'demo-guestlight.firebaseapp.com',
  projectId: 'demo-guestlight',
};

export function createFirebase(config: FirebaseConfig, options: FirebaseOptions = {}): FirebaseHandles {
  const name = options.name ?? '[DEFAULT]';
  const existing = getApps().some((a) => a.name === name);
  const app = existing ? getApp(name) : initializeApp(config, name);

  // initializeAuth/initializeFirestore throw when called twice, so reuse a finished setup.
  const cached = handles.get(app.name);
  if (cached) return cached;

  // Before Auth and Firestore, so that their first requests carry the token.
  if (options.appCheckSiteKey && !options.emulators) startAppCheck(app, options.appCheckSiteKey);

  const auth = initializeAuth(app, {
    persistence:
      options.persistence === 'memory' ? inMemoryPersistence : [indexedDBLocalPersistence, browserLocalPersistence],
  });
  const db = initializeFirestore(app, { ignoreUndefinedProperties: true });

  if (options.emulators) {
    connectAuthEmulator(auth, 'http://127.0.0.1:9099', { disableWarnings: true });
    connectFirestoreEmulator(db, '127.0.0.1', 8080);
  }

  const result = { app, auth, db };
  handles.set(app.name, result);
  return result;
}

const handles = new Map<string, FirebaseHandles>();

// App Check shows Firebase that a request comes from this site. Its reCAPTCHA is invisible. A
// browser that cannot run it still gets the app; only enforcement in the console would refuse it.
function startAppCheck(app: FirebaseApp, siteKey: string): void {
  try {
    initializeAppCheck(app, { provider: new ReCaptchaEnterpriseProvider(siteKey), isTokenAutoRefreshEnabled: true });
  } catch (error) {
    console.warn('App Check did not start', error);
  }
}

// The app's Firebase, from the VITE_FIREBASE_* variables (public web config, see .env.local).
// With VITE_USE_EMULATORS=true it talks to the local emulators instead of the live project.
export function defaultFirebase(): FirebaseHandles {
  const env = import.meta.env;
  if (env['VITE_USE_EMULATORS'] === 'true') {
    return createFirebase(EMULATOR_CONFIG, { emulators: true });
  }
  if (!env['VITE_FIREBASE_API_KEY']) {
    throw new Error('This build has no Firebase configuration (VITE_FIREBASE_* are not set).');
  }
  return createFirebase(
    {
      apiKey: env['VITE_FIREBASE_API_KEY'] as string,
      authDomain: env['VITE_FIREBASE_AUTH_DOMAIN'] as string,
      projectId: env['VITE_FIREBASE_PROJECT_ID'] as string,
      storageBucket: env['VITE_FIREBASE_STORAGE_BUCKET'] as string | undefined,
      messagingSenderId: env['VITE_FIREBASE_MESSAGING_SENDER_ID'] as string | undefined,
      appId: env['VITE_FIREBASE_APP_ID'] as string | undefined,
    },
    { appCheckSiteKey: env['VITE_RECAPTCHA_SITE_KEY'] as string | undefined },
  );
}
