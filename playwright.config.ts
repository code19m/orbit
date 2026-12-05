import { defineConfig, devices } from '@playwright/test';

/**
 * `pnpm test:e2e` starts the emulators, and Playwright starts the e2e dev server on 4173. When
 * another checkout already uses 4173, run with `E2E_PORT=4190` (for example): Playwright then
 * starts the dev server on that port instead.
 */
const PORT = Number(process.env.E2E_PORT ?? 4173);
const CI = Boolean(process.env.CI);

export default defineConfig({
  testDir: 'tests/e2e',
  // Tests share nothing: each signs in as its own new account, and the fake AI runs in the page.
  fullyParallel: true,
  workers: CI ? 2 : 1,
  forbidOnly: CI,
  retries: CI ? 1 : 0,
  reporter: CI ? [['github'], ['html', { open: 'never' }]] : 'list',
  // Most checks wait for a write to the Firestore emulator; one that other test runs keep busy
  // can take several seconds to answer.
  expect: { timeout: 10_000 },
  use: {
    baseURL: `http://localhost:${PORT}`,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  projects: [
    { name: 'desktop', use: { ...devices['Desktop Chrome'] } },
    { name: 'mobile', use: { ...devices['Pixel 7'] } },
  ],
  webServer: {
    command:
      PORT === 4173 ? 'pnpm dev:e2e' : `pnpm exec vite --mode e2e --port ${PORT} --strictPort`,
    url: `http://localhost:${PORT}`,
    reuseExistingServer: !CI,
    timeout: 60_000,
  },
});
