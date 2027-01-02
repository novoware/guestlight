<h1 align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="brand/wordmark-on-dark.svg">
    <img src="brand/wordmark-on-light.svg" alt="GuestLight" width="420">
  </picture>
</h1>

Party karaoke in the browser, powered by YouTube. No app to install and nothing to pay for.

- **Stage**: the host opens GuestLight on the TV, and a QR code appears on screen.
- **Remote**: guests scan the QR code with their phones, type a name, and add songs. They can pick from the host's song library or paste a YouTube link.
- **Now Playing**: the shared list plays on its own, removes each song once it's sung, and updates live on every phone. Songs play in the order they were added; the host can switch to a fair round-robin rotation.
- **Studio**: the host builds the song library, with lookups by singer, language, genre and decade, plus their own lists. An AI curator suggests songs, finds the karaoke videos and fills in the tags. The host approves everything before guests see it.

> Status: early development. See the build plan in [`docs/architecture.md`](docs/architecture.md#build-plan-with-claude).

## How it works

GuestLight is a static web app (PWA) with no backend server:

| Piece | Used for |
| --- | --- |
| React + TypeScript + Vite | One app that runs as Stage, Remote and Studio |
| Firebase (free Spark plan) | Host Google sign-in, anonymous guests, the song library and live party rooms in Firestore |
| YouTube IFrame Player | Playback on the TV |
| YouTube Data API | Checking videos when the host curates or a guest pastes a link (the app never searches YouTube for guests) |
| Gemini, Claude or OpenAI API | The AI curator in Studio (optional) |
| Google Drive | Library backup, in the host's own Drive |
| GitHub Pages + Actions | Hosting and CI |

The full design is in [`docs/architecture.md`](docs/architecture.md). Before sharing your copy, go through the [launch checklist](docs/launch-checklist.md).

## Getting started

You'll need:

- Node.js (LTS)
- A Firebase project on the Spark plan, with Google and Anonymous sign-in turned on and Firestore created
- A YouTube Data API v3 browser key, restricted to your site's domain and `localhost`
- Optionally, an AI key for the curator: Gemini (free tier, from Google AI Studio), Claude or OpenAI (both paid)

Put your keys in `.env.local`, which git ignores (copy `.env.local.example`). Never commit keys.

```bash
npm install
npm run dev        # http://localhost:5173/guestlight/
npm test           # unit tests
npm run test:e2e   # Playwright: route tests plus a whole ten-song party, against the emulators
npm run emulators  # Firebase emulators (needs JDK 25 or newer)
npm run test:emulator  # security rules and room sync, against the emulators
```

The deploy workflow reads the same variable names from GitHub repository secrets
(Settings > Secrets and variables > Actions). Set Pages to the GitHub Actions source.

```bash
npm install
npm run emulators    # Firebase Emulator Suite
npm run dev          # local dev server
npm test             # unit tests
```

## Project layout

```text
src/
  core/       pure domain logic (no React, Firebase or browser APIs)
  ports/      interfaces to outside services
  adapters/   Firebase, YouTube, AI and Drive implementations
  ui/         React screens: stage/, remote/, studio/
docs/
  architecture.md
CLAUDE.md     guidance for building with Claude Code
```

## Building with Claude

This project is built with Claude Code, one phase at a time. `CLAUDE.md` holds the rules for the codebase, and the build plan in `docs/architecture.md` lists the phases with a starter prompt.

## Notes

- GuestLight plays YouTube videos through the official embedded player and follows the YouTube API Services policies. Stored YouTube data is refreshed or deleted at least every 30 days.
- Ads may play for viewers without YouTube Premium.
- GuestLight is not affiliated with YouTube or Google.
