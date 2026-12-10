import { defineConfig } from '@playwright/test';

/**
 * End-to-end tests against the dev server. CI installs Playwright's Chromium;
 * locally, set PW_CHROME=/path/to/chrome to reuse an existing browser.
 */
export default defineConfig({
  testDir: 'e2e',
  // A software-rendered VRM character runs at ~6 fps in the world view; real GPUs run it at full rate.
  timeout: 120_000,
  expect: { timeout: 15_000 },
  // Each page software-renders WebGL; more workers than this starve the CPU and time out.
  workers: 2,
  reporter: process.env.CI ? 'github' : 'list',
  use: {
    baseURL: 'http://localhost:5199',
    launchOptions: {
      executablePath: process.env.PW_CHROME || undefined,
      args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
    },
  },
  webServer: {
    command: 'npx vite --port 5199 --strictPort',
    url: 'http://localhost:5199',
    reuseExistingServer: !process.env.CI,
  },
});
