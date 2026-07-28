import { defineConfig } from '@playwright/test';

function deploymentBaseUrl() {
  const value = process.env.OPS_BASE_URL?.trim();
  if (!value) {
    throw new Error(
      'OPS_BASE_URL is required for the deployment-readiness gate'
    );
  }

  const url = new URL(value);
  const allowHttp = process.env.OPS_ALLOW_HTTP === 'true';
  if (url.protocol !== 'https:' && !allowHttp) {
    throw new Error(
      'OPS_BASE_URL must use HTTPS; set OPS_ALLOW_HTTP=true only for a local Compose rehearsal'
    );
  }
  return url.toString().replace(/\/$/, '');
}

export default defineConfig({
  testDir: './tests/ops',
  testMatch: '**/*.spec.ts',
  fullyParallel: false,
  forbidOnly: true,
  retries: process.env.CI ? 2 : 0,
  workers: 1,
  timeout: 30_000,
  expect: { timeout: 5_000 },
  outputDir: 'test-results/ops',
  reporter: process.env.CI
    ? [
        ['dot'],
        ['github'],
        ['html', { open: 'never', outputFolder: 'playwright-report/ops' }],
      ]
    : [
        ['list'],
        ['html', { open: 'never', outputFolder: 'playwright-report/ops' }],
      ],
  use: {
    baseURL: deploymentBaseUrl(),
    browserName: 'chromium',
    ignoreHTTPSErrors: false,
    navigationTimeout: 20_000,
    trace: 'on-first-retry',
    screenshot: 'only-on-failure',
    video: 'retain-on-failure',
  },
  projects: [{ name: 'deployment-readiness' }],
});
