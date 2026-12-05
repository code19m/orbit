import { defineConfig, devices } from '@playwright/test';

/**
 * `pnpm test:e2e` starts the emulators and the e2e dev server on 4173. To run against a dev
 * server on another port (another checkout already uses 4173), start
 * `pnpm exec vite --mode e2e --port 4190 --strictPort` and run with `E2E_PORT=4190`.
 */
const PORT = Number(process.env.E2E_PORT ?? 4173);
const CI = Boolean(process.env.CI);

export default defineConfig({
  testDir: 'tests/e2e',
  fullyParallel: false, // tests share the emulator project
  workers: 1,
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
