import { defineConfig } from '@playwright/test';

/**
 * Live tests of the Electron shell. They launch the built app (`npm run desktop:build` first, or use
 * `npm run e2e:desktop`). Set ORCA_E2E_APP=/path/to/orca to test a packaged build instead of the checkout.
 * Kept apart from playwright.config.ts so `npm run e2e` stays web-only.
 */
export default defineConfig({
  testDir: 'e2e-desktop',
  timeout: 120_000,
  expect: { timeout: 20_000 },
  // Each test owns an Electron process and a temp profile, but they share one GPU and one session bus.
  workers: 1,
  reporter: process.env.CI ? 'github' : 'list',
});
