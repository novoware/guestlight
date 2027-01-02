const calls = vi.hoisted(() => ({ appCheck: vi.fn(), providers: [] as string[] }));

vi.mock('firebase/app', () => ({
  getApps: () => [],
  getApp: vi.fn(),
  initializeApp: (_config: unknown, name: string) => ({ name }),
}));
vi.mock('firebase/auth', () => ({
  initializeAuth: () => ({}),
  connectAuthEmulator: vi.fn(),
  browserLocalPersistence: {},
  indexedDBLocalPersistence: {},
  inMemoryPersistence: {},
}));
vi.mock('firebase/firestore', () => ({ initializeFirestore: () => ({}), connectFirestoreEmulator: vi.fn() }));
vi.mock('firebase/app-check', () => ({
  initializeAppCheck: calls.appCheck,
  ReCaptchaEnterpriseProvider: class {
    constructor(key: string) {
      calls.providers.push(key);
    }
  },
}));

// A fresh module each time: Firebase is set up once and remembered.
async function start(env: Record<string, string>) {
  vi.resetModules();
  vi.stubEnv('VITE_USE_EMULATORS', '');
  vi.stubEnv('VITE_FIREBASE_API_KEY', 'key');
  vi.stubEnv('VITE_RECAPTCHA_SITE_KEY', '');
  for (const [name, value] of Object.entries(env)) vi.stubEnv(name, value);
  return (await import('./firebase-app')).defaultFirebase();
}

beforeEach(() => {
  calls.appCheck.mockReset();
  calls.providers.length = 0;
});
afterEach(() => vi.unstubAllEnvs());

describe('App Check', () => {
  it('is off until a site key is set', async () => {
    await start({});
    expect(calls.appCheck).not.toHaveBeenCalled();
  });

  it('starts with the site key, and keeps its token fresh', async () => {
    const { app } = await start({ VITE_RECAPTCHA_SITE_KEY: 'site-key' });
    expect(calls.providers).toEqual(['site-key']);
    expect(calls.appCheck).toHaveBeenCalledWith(app, expect.objectContaining({ isTokenAutoRefreshEnabled: true }));
  });

  it('is never used against the emulators', async () => {
    await start({ VITE_RECAPTCHA_SITE_KEY: 'site-key', VITE_USE_EMULATORS: 'true' });
    expect(calls.appCheck).not.toHaveBeenCalled();
  });

  it('does not stop the app when it cannot start', async () => {
    calls.appCheck.mockImplementation(() => {
      throw new Error('this browser is too old');
    });
    await expect(start({ VITE_RECAPTCHA_SITE_KEY: 'site-key' })).resolves.toHaveProperty('db');
  });
});
