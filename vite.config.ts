/// <reference types="vitest/config" />
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import legacy from '@vitejs/plugin-legacy';
import { VitePWA } from 'vite-plugin-pwa';

// GitHub Pages serves the site at /guestlight/.
const base = '/guestlight/';

// The AI libraries only Studio uses, and only once a host picks that AI. Their chunks are named
// "ai-…" so phones never precache them.
const AI_SDK = /node_modules\/(?:@google\/genai|@anthropic-ai\/sdk|openai)\//;

// `vite build --mode e2e` is the build Playwright drives: emulators, a scripted player and a small
// fixture library. __E2E__ is a constant, so none of that is in the production bundle.
export default defineConfig(({ mode }) => ({
  define: { __E2E__: JSON.stringify(mode === 'e2e') },
  base,
  build: {
    manifest: true,
    rollupOptions: {
      output: {
        chunkFileNames: (chunk) =>
          chunk.moduleIds.some((id) => AI_SDK.test(id)) ? 'assets/ai-[name]-[hash].js' : 'assets/[name]-[hash].js',
      },
    },
  },
  plugins: [
    react(),
    // Older smart-TV engines (Tizen, webOS) need ES2017-level output. Modern browsers
    // ignore the nomodule legacy bundles, so Remote on phones never downloads them.
    legacy({ targets: ['chrome >= 56'], modernPolyfills: false }),
    VitePWA({
      registerType: 'prompt',
      manifest: {
        name: 'GuestLight',
        short_name: 'GuestLight',
        description: 'Party karaoke powered by YouTube',
        theme_color: '#0f0b1e',
        background_color: '#0f0b1e',
        display: 'standalone',
        start_url: base,
        scope: base,
        icons: [
          { src: 'pwa-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
          { src: 'pwa-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
          { src: 'maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
          { src: 'icon.svg', sizes: 'any', type: 'image/svg+xml', purpose: 'any' },
        ],
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,svg,png,ico,webmanifest}'],
        // Legacy (TV) bundles are fetched by old browsers only; never precache them on phones.
        globIgnores: ['**/*-legacy-*.js', '**/ai-*.js'],
        navigateFallback: `${base}index.html`,
      },
    }),
  ],
  test: {
    globals: true,
    environment: 'jsdom',
    setupFiles: ['src/test/setup.ts'],
    include: ['src/**/*.test.{ts,tsx}'],
  },
}));
