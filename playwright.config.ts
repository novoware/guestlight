import { defineConfig, devices } from '@playwright/test';

const PORT = 4173;

export default defineConfig({
  testDir: 'e2e',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [['github'], ['html', { open: 'never' }]] : 'list',
  use: {
    baseURL: `http://localhost:${PORT}/guestlight/`,
    trace: 'retain-on-failure',
  },
  projects: [
    // The host's TV: 1080p landscape.
    { name: 'tv', use: { ...devices['Desktop Chrome'], viewport: { width: 1920, height: 1080 } } },
    // A guest's phone.
    { name: 'mobile', use: { ...devices['Pixel 7'] } },
  ],
  webServer: {
    command: `npm run build -- --mode e2e && npm run preview -- --port ${PORT} --strictPort`,
    url: `http://localhost:${PORT}/guestlight/`,
    reuseExistingServer: !process.env.CI,
    timeout: 120_000,
  },
});
