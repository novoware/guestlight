import { defineConfig, devices } from '@playwright/test';

const PORT = 4173;

export default defineConfig({
  testDir: 'e2e',
  // The party and Studio tests share one set of emulators and each wipes them first, so test
  // files run one at a time.
  workers: 1,
  fullyParallel: false,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [['github'], ['html', { open: 'never' }]] : 'list',
  use: {
    baseURL: `http://localhost:${PORT}/guestlight/`,
    trace: 'retain-on-failure',
  },
  projects: [
    // The host's TV: 1080p landscape.
    // It also runs the whole-party test, which opens its own TV and phone windows.
    { name: 'tv', use: { ...devices['Desktop Chrome'], viewport: { width: 1920, height: 1080 } } },
    // A guest's phone.
    { name: 'mobile', use: { ...devices['Pixel 7'] }, testIgnore: /(party|studio|links)\.spec\.ts/ },
  ],
  webServer: {
    command: `npm run build -- --mode e2e && npm run preview -- --port ${PORT} --strictPort`,
    url: `http://localhost:${PORT}/guestlight/`,
    reuseExistingServer: !process.env.CI,
    timeout: 120_000,
  },
});
