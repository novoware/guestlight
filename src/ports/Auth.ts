// Who is using the app. The host signs in with Google; guests are anonymous.

export interface AuthUser {
  uid: string;
  isHost: boolean; // signed in with Google, so allowed to create rooms and own a library
}

export type Unsubscribe = () => void;

export interface Auth {
  current(): AuthUser | null;
  // Fires with the signed-in user, or null. Fires once at start once the saved session is known.
  onChange(listener: (user: AuthUser | null) => void): Unsubscribe;
  signInHost(): Promise<AuthUser>;
  signInGuest(): Promise<AuthUser>; // anonymous; keeps the same uid across reloads
  signOut(): Promise<void>;
}
