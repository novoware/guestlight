import { defineConfig } from 'vitest/config';

// Security-rules tests. They need the Firestore emulator: run them with `npm run test:rules`.
export default defineConfig({
  test: {
    globals: true,
    environment: 'node',
    include: ['rules-tests/**/*.test.ts'],
    // Tests share one emulator database, so run files one at a time.
    fileParallelism: false,
    testTimeout: 20_000,
  },
});
