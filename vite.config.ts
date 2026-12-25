import { fileURLToPath, URL } from 'node:url';
import solid from '@solidjs/vite-plugin';
import type { Plugin } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';
import { defineConfig } from 'vitest/config';
import { deployProblems } from './src/data/config.ts';

// Manifest colours must be literal values. They mirror --shell and --bg in src/styles/tokens.css.
const SHELL_LIGHT = '#0E2A47';
const BG_LIGHT = '#EFF1F0';

/**
 * Writes `.vite/deploy-check.json` into the build: what stops this build from going live,
 * checked against the env the build really used. Any build may be made without a real config
 * (CI does); `scripts/check-deploy.mjs` refuses to deploy one (firebase.json "predeploy").
 * firebase-tools gives predeploy commands the id of the project being deployed to as
 * GCLOUD_PROJECT, so the build is also checked against that project. The Hosting "ignore" list
 * in firebase.json skips the files in dot-folders, so this one is never deployed.
 */
function deployCheck(): Plugin {
  let problems: string[] = [];
  return {
    name: 'orbit:deploy-check',
    apply: 'build',
    configResolved(config) {
      problems = deployProblems(config.env, process.env.GCLOUD_PROJECT);
    },
    generateBundle() {
      this.emitFile({
        type: 'asset',
        fileName: '.vite/deploy-check.json',
        source: `${JSON.stringify({ problems }, null, 2)}\n`,
      });
    },
  };
}

export default defineConfig({
  plugins: [
    deployCheck(),
    solid(),
    VitePWA({
      strategies: 'generateSW',
      // The app shows its own "new version" banner, so an update never reloads mid-session.
      registerType: 'prompt',
      injectRegister: false,
      manifest: {
        id: '/',
        name: 'Orbit',
        short_name: 'Orbit',
        description:
          'Capture English words and study questions, then practise them at the right time.',
        lang: 'en',
        start_url: '/',
        scope: '/',
        display: 'standalone',
        background_color: BG_LIGHT,
        theme_color: SHELL_LIGHT,
        // Chrome looks for a new icon for an installed app only when the icon's address changes,
        // so a new mark gets new file names (scripts/generate-icons.mjs).
        icons: [
          { src: '/icon-planet-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
          { src: '/icon-planet-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
          {
            src: '/icon-planet-maskable-512.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'maskable',
          },
        ],
        share_target: {
          action: '/capture',
          method: 'GET',
          params: { title: 'title', text: 'text', url: 'url' },
        },
      },
      workbox: {
        // Precache the app only, with the speech engine, its words and its licences. What a device
        // keeps of the data is not here (ADR 0020), nor are the speech models (ADR 0021).
        globPatterns: ['**/*.{js,css,html,svg,png,woff2,webmanifest,wasm,txt}'],
        navigateFallback: '/index.html',
        // Firebase Hosting serves the auth handler under /__/; the service worker must not answer it.
        navigateFallbackDenylist: [/^\/__\//],
        cleanupOutdatedCaches: true,
      },
    }),
  ],
  resolve: {
    alias: {
      '~': fileURLToPath(new URL('./src', import.meta.url)),
      // Firestore brings it in for a kind of query that Orbit does not have.
      re2js: fileURLToPath(new URL('./src/data/no-patterns.ts', import.meta.url)),
    },
  },
  build: {
    // Keep licence comments (/*! ... */): the icon set's ISC and MIT notices must ship.
    rolldownOptions: { output: { comments: { legal: true } } },
    target: 'es2023',
    sourcemap: true,
    // Read by scripts/check-budget.mjs. Never deployed: firebase.json skips files in dot-folders.
    manifest: true,
  },
  test: {
    coverage: {
      provider: 'v8',
      include: ['src/**/*.{ts,tsx}'],
      exclude: ['src/**/*.test.{ts,tsx}', 'src/**/*.d.ts', 'src/main.tsx', 'src/test/**'],
      reporter: ['text-summary', 'html', 'lcov'],
      thresholds: {
        'src/domain/**': { branches: 100, functions: 100, lines: 100, statements: 100 },
      },
    },
    projects: [
      {
        test: {
          name: 'unit',
          environment: 'node',
          include: ['src/**/*.test.ts'],
          setupFiles: ['src/test/setup-solid.ts'],
        },
      },
      {
        test: {
          name: 'dom',
          environment: 'jsdom',
          include: ['src/**/*.test.tsx'],
          setupFiles: ['src/test/setup-dom.ts', 'src/test/setup-solid.ts'],
        },
      },
      {
        test: {
          name: 'emulator',
          environment: 'node',
          include: ['tests/emulator/**/*.test.ts'],
          // One emulator for all files: run them one at a time so clearing data is safe.
          fileParallelism: false,
          testTimeout: 15_000,
        },
      },
    ],
  },
});
