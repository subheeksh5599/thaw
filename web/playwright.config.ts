import { defineConfig, devices } from '@playwright/test';

// Local build by default. BASE_URL=https://... runs the same tests against a deployed site.
const live = process.env.BASE_URL;
export default defineConfig({
  testDir: 'e2e',
  timeout: 60_000,
  retries: process.env.CI ? 2 : 0,
  workers: 2,
  use: { baseURL: live ?? 'http://localhost:3417', trace: 'retain-on-failure', ...devices['Desktop Chrome'] },
  webServer: live ? undefined : { command: 'npx next start -p 3417', url: 'http://localhost:3417', reuseExistingServer: !process.env.CI },
});
