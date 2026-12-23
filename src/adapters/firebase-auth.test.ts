import type { Auth as FirebaseAuth } from 'firebase/auth';
import { createFirebaseAuth } from './firebase-auth';

// A stand-in for Firebase's auth: one stored user, and listeners told when it changes.
interface FakeUser {
  uid: string;
  isAnonymous: boolean;
  providerData: { providerId: string }[];
  getIdToken: () => Promise<string>;
}
const fake = vi.hoisted(() => ({ auth: null as unknown as Record<string, unknown>, listeners: new Set<(u: unknown) => void>() }));

vi.mock('firebase/auth', () => ({
  onAuthStateChanged: (_auth: unknown, cb: (u: unknown) => void) => {
    fake.listeners.add(cb);
    queueMicrotask(() => cb(fake.auth['currentUser']));
    return () => fake.listeners.delete(cb);
  },
  signOut: vi.fn(async () => {
    fake.auth['currentUser'] = null;
    fake.listeners.forEach((cb) => cb(null));
  }),
  signInAnonymously: vi.fn(async () => {
    const user = makeUser('fresh-guest', async () => 'token');
    fake.auth['currentUser'] = user;
    fake.listeners.forEach((cb) => cb(user));
    return { user };
  }),
}));

function makeUser(uid: string, getIdToken: () => Promise<string>, google = false): FakeUser {
  return { uid, isAnonymous: !google, providerData: google ? [{ providerId: 'google.com' }] : [], getIdToken };
}
const failWith = (code: string) => () => Promise.reject(Object.assign(new Error(code), { code }));

function setup(user: FakeUser | null) {
  fake.listeners.clear();
  fake.auth = { currentUser: user, authStateReady: async () => {} };
  const port = createFirebaseAuth(fake.auth as unknown as FirebaseAuth);
  const seen: (string | null)[] = [];
  port.onChange((u) => seen.push(u?.uid ?? null));
  return { port, seen };
}
const settle = async (ms = 0) => void (await vi.advanceTimersByTimeAsync(ms));

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe('a stored login that can no longer be renewed', () => {
  // Seen on the Auth emulator after a restart, and possible on the real service if a stored
  // refresh token is rejected: Firebase keeps the user "signed in" but every request fails.
  it.each(['auth/invalid-refresh-token', 'auth/user-token-expired', 'auth/user-disabled', 'auth/user-not-found', 'auth/invalid-user-token'])(
    'signs the person out on %s, and never reports them as signed in',
    async (code) => {
      const { seen } = setup(makeUser('ghost', failWith(code)));
      await settle();
      expect(fake.auth['currentUser']).toBeNull();
      expect(seen).not.toContain('ghost');
      expect(seen.at(-1)).toBeNull();
    },
  );

  it('lets a guest start over with a new anonymous login', async () => {
    const { port, seen } = setup(makeUser('ghost', failWith('auth/invalid-refresh-token')));
    const user = await port.signInGuest();
    expect(user).toEqual({ uid: 'fresh-guest', isHost: false });
    await settle();
    expect(seen.at(-1)).toBe('fresh-guest');
    expect(seen).not.toContain('ghost');
  });
});

describe('a stored login that is fine', () => {
  it('keeps a working login, host or guest', async () => {
    const { seen } = setup(makeUser('hugo', async () => 'token', true));
    await settle();
    expect(seen).toEqual(['hugo']);
    expect(fake.auth['currentUser']).not.toBeNull();
  });

  it('keeps the login when the phone is simply offline', async () => {
    const { seen } = setup(makeUser('guest', failWith('auth/network-request-failed')));
    await settle();
    expect(seen).toEqual(['guest']);
  });

  it('keeps the login on an error it does not recognize, rather than logging people out by mistake', async () => {
    const { seen } = setup(makeUser('guest', failWith('auth/internal-error')));
    await settle();
    expect(seen).toEqual(['guest']);
  });

  it('does not wait forever for a slow network', async () => {
    const { seen } = setup(makeUser('guest', () => new Promise<string>(() => {})));
    await settle(1_000);
    expect(seen).toEqual([]);
    await settle(10_000);
    expect(seen).toEqual(['guest']);
  });

  it('reports nobody when there is no stored login', async () => {
    const { seen } = setup(null);
    await settle();
    expect(seen).toEqual([null]);
  });
});
