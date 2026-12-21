import { defineConfig } from 'vitest/config';

// Tests that need the Firebase emulators (security rules, room sync): run with `npm run test:emulator`.
export default defineConfig({
  test: {
    globals: true,
    environment: 'node',
    include: ['emulator-tests/**/*.test.ts'],
    // Tests share one emulator database, so run files one at a time.
    fileParallelism: false,
    testTimeout: 20_000,
  },
});
