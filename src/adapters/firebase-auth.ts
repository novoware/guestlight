import { onAuthStateChanged, signInAnonymously, signOut, type Auth as FirebaseAuth, type User } from 'firebase/auth';
import type { Auth, AuthUser } from '../ports/Auth';

function toUser(user: User | null): AuthUser | null {
  if (!user) return null;
  const google = !user.isAnonymous && user.providerData.some((p) => p.providerId === 'google.com');
  return { uid: user.uid, isHost: google };
}

// Errors that mean the stored login is dead: Firebase cannot renew it and never will. Network
// errors are not in this list, so a phone that is merely offline keeps its login.
const DEAD_LOGIN = new Set([
  'auth/invalid-refresh-token', // what the Auth emulator says after a restart; rare on the real service
  'auth/user-token-expired',
  'auth/user-disabled',
  'auth/user-not-found',
  'auth/invalid-user-token',
]);
const CHECK_TIMEOUT_MS = 8_000;

// Firebase remembers the signed-in user between visits. If that login can no longer be renewed
// (the account was deleted or disabled, or the Auth emulator was restarted), the SDK can leave
// the user "signed in" while every request fails, and Firestore then reports "client is
// offline". So at startup we ask for a token (which only touches the network when the stored
// one has expired) and sign out for good if Firebase says the login is dead.
async function dropDeadLogin(auth: FirebaseAuth): Promise<void> {
  await auth.authStateReady();
  const user = auth.currentUser;
  if (!user) return;
  const timeout = new Promise<void>((resolve) => setTimeout(resolve, CHECK_TIMEOUT_MS));
  try {
    await Promise.race([user.getIdToken(), timeout]);
  } catch (error) {
    const code = (error as { code?: unknown }).code;
    if (typeof code === 'string' && DEAD_LOGIN.has(code) && auth.currentUser === user) await signOut(auth);
  }
}

export function createFirebaseAuth(auth: FirebaseAuth): Auth {
  const checked = dropDeadLogin(auth).catch(() => {}); // a failed check must never block the app

  return {
    current: () => toUser(auth.currentUser),

    // Nobody is reported as signed in until their stored login has been checked, so a dead one
    // is never shown to the app.
    onChange(listener) {
      return onAuthStateChanged(auth, () => {
        void checked.then(() => listener(toUser(auth.currentUser)));
      });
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
      await checked;
      if (auth.currentUser) return toUser(auth.currentUser)!;
      const result = await signInAnonymously(auth);
      return toUser(result.user)!;
    },

    signOut: () => signOut(auth),
  };
}
