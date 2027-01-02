# GuestLight

Party karaoke web app that plays YouTube karaoke videos. The host runs **Stage** on the TV browser; guests scan a QR code and use **Remote** on their phones to add songs to the **Now Playing** list, which plays itself and drops each song once it's sung. Songs come from the host's curated library, built in **Studio** with help from an AI curator. Guests can also paste a YouTube link.

The full design is in `docs/architecture.md`. Read it before starting any phase, and follow it. If a task conflicts with it, stop and ask; don't change the design on your own.

## Stack

- TypeScript (strict), React, React Router (SPA), Zustand, Vite, `vite-plugin-pwa`, `@vitejs/plugin-legacy` for the Stage chunk
- Firebase JS SDK (modular): Auth (host Google, guests anonymous) and Firestore. No Cloud Functions; security rules are the only backend logic
- YouTube IFrame Player API for playback; YouTube Data API v3 only for `videos.list` and `search.list`
- MiniSearch (library search), Dexie (IndexedDB), `qrcode`
- AI curator: `@google/genai` (Gemini) and Chrome's `LanguageModel` (Prompt API), both behind the `Curator` port
- Hosting: GitHub Pages. CI and jobs: GitHub Actions
- Tests: Vitest, Playwright, Firebase Emulator Suite

## Layout

```text
src/
  core/       pure domain logic: model, rotation, commands, library, matching, link parsing
  ports/      interfaces: RoomSync, LibraryStore, LibraryWriter, Player, YouTubeData, LinkLookup, GuestPicks, LocalSettings, Curator, Backup
  adapters/   implementations of the ports (Firestore, IFrame API, Data API, Gemini, Chrome AI, Drive)
  ui/         React: stage/, remote/, studio/ (one lazy chunk each), hooks/
firestore.rules
docs/architecture.md
.github/workflows/  ci.yml, deploy.yml, prune.yml, refresh.yml
```

Routes: `/stage`, `/r/:code`, `/studio`. Studio has its own ports and composition root (`src/composition-studio.ts`), loaded only on `/studio`.

## Rules for this codebase

- `src/core/` imports nothing from React, Firebase or the browser. It must stay pure and unit-tested.
- UI code talks to the outside world only through `ports/`. Adapters are the only files that import Firebase, YouTube or AI SDKs.
- Studio code (YouTube Data API and AI adapters) must never end up in the Stage or Remote bundles.
- Nothing may be drawn over the YouTube player. The QR code, Up Next and reactions go in the side rail or the "Next up" card. One exception, chosen by the owner: in full screen the side rail is gone, so a small box with the song now on, Up next and a small exit-full-screen icon sits in the top-right corner (`fs-overlay`). The box grows to hold the join QR and room code only while the host has switched that on (`settings.videoQr`, off by default). YouTube's Required Minimum Functionality forbids overlays, so this is a known policy risk the owner accepted; do not add anything else over the video.
- Create the YouTube player once and change songs with `loadVideoById`. Never re-mount the iframe.
- AI output never supplies video IDs. Every video ID comes from a YouTube API response and is verified with `videos.list`.
- The app never calls `search.list` on behalf of guests. Guests use the library or paste a link.
- Keep Firestore reads low: one room document per party, no progress ticks, the library packed into chunk documents.
- Stored YouTube data must be refreshed or deleted within 30 days. Every song keeps `refreshedAt`.
- Size budget: Stage and Remote under about 300 KB gzipped each (Firebase's SDKs are about 170 KB of that). No heavy UI kits.

## Secrets and data

- Keys live in `.env.local` (git-ignored) and GitHub secrets. Never print, commit or hard-code key values. Refer to them by variable name.
- Develop and test against the Firebase Emulator Suite only. Never write to the live Firebase project.
- Changes to `firestore.rules` need emulator tests, and Hugo reviews them before merge.

## Commands

```bash
npm install
npm run dev          # local dev server (http://localhost:5173/guestlight/)
npm run typecheck    # tsc --noEmit
npm test             # Vitest unit tests
npm run build        # typecheck + production build into dist/
npm run test:size    # after build: size budget and Studio-not-in-Stage/Remote check
npm run test:e2e     # Playwright against the emulators: builds in e2e mode, runs the whole-party test; needs the emulator ports free
npm run emulators    # Firebase Emulator Suite (project demo-guestlight); needs JDK 25+
npm run seed:library -- <hostUid>   # starter songs into the emulator as that host's library (emulator only)
npm run test:emulator # security-rules and room-sync tests against the emulators (starts and stops them)
```

The app is served under `/guestlight/` (GitHub Pages), so routes and the PWA scope live there.

## How we work

- Work one phase at a time, as listed in "Build plan with Claude" in `docs/architecture.md`.
- Start each phase with a short plan (files and tests) and wait for approval before writing code.
- Write tests first for `core/`. Finish a phase only when all tests pass.
- End each session with a summary of what changed and what to test by hand.
- Keep commits small and focused, with clear messages.
