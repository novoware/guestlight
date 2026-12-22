# The real party test (end of Phase 4)

Goal: on your own TV, with three phones, run **10 songs** without anyone touching the TV after
pressing Start. The automated version of this (`e2e/party.spec.ts`) passes against the emulators
with a scripted player. This is the test with real YouTube, real Firebase and a real TV browser.

Nothing here is automated, and nothing in it is done by Claude: it needs your accounts and your
hardware. Claude never writes to the live Firebase project.

## 1. Before the day (about 20 minutes)

Do these in order. Tick each when done.

- [ ] **Starter library is fresh.** The 30 starter songs expire after 30 days (YouTube's data rule),
      and the app leaves expired ones out. Run `npm run build:starter-library`, look over the table,
      then commit `src/data/starter-library.json`. Do this within a few days of the test.
- [ ] **Six GitHub secrets.** Repo → Settings → Secrets and variables → Actions. Add the six
      `VITE_FIREBASE_*` names that `.github/workflows/deploy.yml` lists. The values are in your
      Firebase console under Project settings → Your apps → Web app, and in `.env.local`.
      `VITE_YOUTUBE_API_KEY` is already used by the deploy build; it is only needed from Phase 5.
- [ ] **Firebase console checks** (live project):
  - [ ] Authentication → Sign-in method: **Google** and **Anonymous** are enabled.
  - [ ] Authentication → Settings → Authorized domains includes **novoware.github.io**. Without it
        the Google sign-in popup fails on the deployed site.
  - [ ] Firestore Database exists (production mode is fine; the rules below replace the defaults).
- [ ] **Firebase browser key** (Google Cloud → Credentials, the key named "Browser key (auto created
      by Firebase)"): its website restrictions include `https://novoware.github.io/*`.
- [ ] **Deploy the security rules** to the live project, once, and again whenever
      `firestore.rules` changes:
      `npx firebase login` (first time), then
      `npx firebase deploy --only firestore:rules --project <your-project-id>`.
      Hugo reviews the rules before this. The default rules would block everything or allow too much.
- [ ] **Put yourself on the list of hosts.** Signing in is not enough to create a party. Follow
      "Add a host" in `docs/firebase-setup.md`: sign in once on `/stage`, copy your UID from
      Authentication → Users, and add the Firestore document `hosts/<your-uid>` with
      `enabled` = true. Stage shows "not allowed to host" until you do.
- [ ] **Merge to `main`.** The Deploy workflow builds with the secrets and publishes to Pages.
      Open https://novoware.github.io/guestlight/stage and check you see "Sign in with Google" and
      not "This build has no Firebase configuration".

## 2. The test

Use the TV's own browser (the one you will use at a party) for Stage. Use three different phones
for Remote, ideally one iPhone and one Android. A fourth device is optional: it is the host's phone.

| # | Do this | Pass if |
|---|---------|---------|
| 1 | On the TV open `/guestlight/stage` and sign in with Google | The QR, a 4-letter code and **Start the party** appear |
| 2 | Scan the QR with phone 1 and join with a name | Phone 1 shows "Waiting for the host to start the party" |
| 3 | Phones 2 and 3 scan and join | All three are in; the code box on the home page also works if you enable open rooms later |
| 4 | Phone 1 adds a song | It appears in the TV's Up next list |
| 5 | Press **Enter** (or OK) on the TV remote | Fullscreen, the first song plays, the waiting banner vanishes on phones |
| 6 | From now on, **do not touch the TV** | |
| 7 | Phones take turns adding songs until 10 are queued | Order rotates between singers; each phone shows "You're 4th, in about N min" |
| 8 | Let songs play to the end | Each ends, a 5-second Next up card shows, the next one starts by itself |
| 9 | Phone 2: **Stop my song** while their song plays | It stops and the next song comes up |
| 10 | Host phone (open the join link, tap Sign in with Google, join): Pause, Resume, Skip | Each works on the TV within a couple of seconds |
| 11 | Reload the TV page once mid-song | After pressing Start again it resumes the same song near where it was; phones keep working |
| 12 | After 10 songs, press **End party** on the TV | "Party ended" on the TV and "This party has ended" on the phones |

## 3. Write down what you see

| What | Notes |
|------|-------|
| Which of the 30 songs did not play (error, blocked, wrong video)? | |
| Any song that was the wrong version or had bad sound? | |
| Did the TV browser go fullscreen? Did the screen stay awake? | |
| Did any song show an ad? Did the song carry on after it, or jump to the next one? How long was the ad? Open `/stage?debug=1` on the TV to see a log of what the player reported (it appears in the side rail); copy the lines if it went wrong. | |
| Did adding songs feel slow with all three phones at once? | |
| Anything that was hard to read from the sofa? | |
| Did any phone show "The party is busy. Try again."? | |

Send those notes back and they decide what Phase 5 fixes first. If a song did not play, note the
title: the library script can swap it.

## If something goes wrong

- **"This build has no Firebase configuration"**: a secret is missing or misspelled. Check the six
  names, re-run the Deploy workflow.
- **The Google popup closes or says the domain is not authorized**: add `novoware.github.io` to
  Authentication → Settings → Authorized domains.
- **Phones say "Could not join"**: the QR was for a different party, or the rules are not deployed.
  Reload the TV, scan the new QR, and re-check that the rules were deployed.
- **TV shows a black player, songs skip one after another**: check the starter library is under
  30 days old, and that the browser key allows the Pages domain. Open the browser console for the
  YouTube error code.
