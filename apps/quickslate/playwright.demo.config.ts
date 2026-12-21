import { defineConfig, devices } from '@playwright/test';

export default defineConfig({
  testDir: './tests/demo',
  workers: 1,
  timeout: 60_000,
  use: {
    ...devices['Desktop Chrome'],
    baseURL: 'http://localhost:15557',
    viewport: { width: 1440, height: 900 },
  },
  webServer: {
    command: 'pnpm demo:preview',
    url: 'http://localhost:15557',
    reuseExistingServer: !process.env.CI,
    timeout: 30_000,
  },
});
