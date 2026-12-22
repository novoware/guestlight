// True only in `vite build --mode e2e` (the Playwright build). Replaced by a constant at build time.
declare const __E2E__: boolean;

interface Window {
  // The scripted player, so end-to-end tests can end songs and report errors. E2E build only.
  __guestlightPlayer?: import('./adapters/fake-player').FakePlayer;
}
