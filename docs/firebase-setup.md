# Firebase setup and day-to-day steps

Everything you do by hand in the Firebase console, in the order you need it. Claude never writes
to the live project, so these steps are yours. The project's web config values are public (they
end up in the built site); the protection is Auth settings plus `firestore.rules`.

Names in the console move around a little between releases. If a label differs, look for the same
idea nearby.

## 1. One-time setup of the live project

1. **Sign-in methods.** Console → Build → Authentication → Sign-in method.
   - Enable **Google** (set a public-facing name and a support email).
   - Enable **Anonymous** (guests use it; they never see a sign-in screen).
2. **Authorized domains.** Authentication → Settings → Authorized domains. `localhost` is there
   already. Add **novoware.github.io**. Without it the Google popup fails on the live site.
3. **Firestore database.** Build → Firestore Database → Create database. Pick a location near you
   and **production mode** (the rules you deploy next replace the defaults).
4. **Deploy the security rules** from this repo:
   ```bash
   npx firebase login                 # first time only; opens a browser
   npx firebase deploy --only firestore:rules --project <your-project-id>
   ```
   The project ID is in Project settings → General. Deploy again whenever `firestore.rules`
   changes, and after you merge it. Hugo reviews rule changes before deploying them.
   Phase 5a added rules for `libraries/{hostUid}`. Until you deploy them, the live site keeps
   working: reading a library is denied, and the app falls back to the bundled starter songs.
5. **Web app config.** Project settings → General → Your apps → the web app → SDK setup and
   configuration. Copy the six values into GitHub secrets (Repo → Settings → Secrets and variables
   → Actions) with exactly these names:
   `VITE_FIREBASE_API_KEY`, `VITE_FIREBASE_AUTH_DOMAIN`, `VITE_FIREBASE_PROJECT_ID`,
   `VITE_FIREBASE_STORAGE_BUCKET`, `VITE_FIREBASE_MESSAGING_SENDER_ID`, `VITE_FIREBASE_APP_ID`.
   The same values go in `.env.local` for local work (git-ignored).
6. **API key restriction.** Google Cloud console → APIs & Services → Credentials → "Browser key
   (auto created by Firebase)". Under website restrictions keep `https://novoware.github.io/*` and
   add `localhost` entries if you test the live project from your laptop.

## 2. Add a host (you, the first time, or anyone else later)

Signing in with Google does not let anyone create a party. Each host is listed by hand.

1. **The person signs in once.** They open `https://novoware.github.io/guestlight/stage` and sign
   in with Google. Stage says "This Google account is not allowed to host parties". That is
   expected: the sign-in made their account, which is what you need.
2. **Find their UID.** Console → Authentication → Users. Match the row by email, then copy the
   **User UID** column (a string like `k3J9xQ...`). It is not secret.
3. **Create their entry.** Console → Firestore Database → Data → **Start collection** (the first
   time) with Collection ID `hosts`, or open `hosts` and press **Add document**.
   - Document ID: the UID you copied (exactly, no spaces).
   - Field `enabled`, type **boolean**, value **true**.
   - Optional field `note`, type string, for example "Sam, friend".
4. **They reload `/stage`.** A party appears. No deploy is needed.

## 3. Pause or remove a host

Open `hosts/<their uid>` in the console and set `enabled` to **false** (or delete the document).
They can no longer create parties. A party that is already running keeps working until it ends or
expires, because it belongs to them as the room's host.

## 4. Things worth checking now and then

- **Usage.** Build → Firestore Database → Usage. The free plan allows 50K reads and 20K writes a
  day. A party of ten people for an evening is a tiny fraction of that.
- **Budget alert.** Google Cloud console → Billing → Budgets & alerts. Even on the free plan, set
  one so a spike emails you.
- **Stale rooms.** Rooms nobody ended stay in Firestore until the Phase 7 clean-up job exists. You
  can delete them by hand from the `rooms` and `codes` collections.
- **Rules in production.** Firestore → Rules shows what is deployed and when. It should match
  `firestore.rules` on `main`.
