import { onAuthStateChanged, signInAnonymously, signOut, type Auth as FirebaseAuth, type User } from 'firebase/auth';
import type { Auth, AuthUser } from '../ports/Auth';

function toUser(user: User | null): AuthUser | null {
  if (!user) return null;
  const google = !user.isAnonymous && user.providerData.some((p) => p.providerId === 'google.com');
  return { uid: user.uid, isHost: google };
}

export function createFirebaseAuth(auth: FirebaseAuth): Auth {
  return {
    current: () => toUser(auth.currentUser),

    onChange(listener) {
      return onAuthStateChanged(auth, (user) => listener(toUser(user)));
    },

    async signInHost() {
      // Loaded on demand: guests never sign in with Google, so Remote does not download this.
      const { GoogleAuthProvider, signInWithPopup, browserPopupRedirectResolver } = await import('firebase/auth');
      const result = await signInWithPopup(auth, new GoogleAuthProvider(), browserPopupRedirectResolver);
      return toUser(result.user)!;
    },

    // Keeps whoever is signed in (a host opening a Remote link stays the host) and otherwise
    // signs in anonymously. The anonymous uid survives reloads.
    async signInGuest() {
      await auth.authStateReady();
      if (auth.currentUser) return toUser(auth.currentUser)!;
      const result = await signInAnonymously(auth);
      return toUser(result.user)!;
    },

    signOut: () => signOut(auth),
  };
}
