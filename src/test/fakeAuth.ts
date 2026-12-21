import type { Auth, AuthUser } from '../ports/Auth';

// An Auth port for tests: sign in as a host or a guest without any network.
export function createFakeAuth(initial: AuthUser | null = null): Auth & { set(user: AuthUser | null): void } {
  let user = initial;
  const listeners = new Set<(u: AuthUser | null) => void>();
  const set = (next: AuthUser | null) => {
    user = next;
    listeners.forEach((l) => l(user));
  };
  return {
    set,
    current: () => user,
    onChange(listener) {
      listeners.add(listener);
      listener(user);
      return () => listeners.delete(listener);
    },
    async signInHost() {
      set({ uid: 'host', isHost: true });
      return user!;
    },
    async signInGuest() {
      if (!user) set({ uid: 'guest', isHost: false });
      return user!;
    },
    async signOut() {
      set(null);
    },
  };
}
