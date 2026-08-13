import { defineConfig } from '@playwright/test';

const localBaseUrl = 'http://127.0.0.1:4173';
const baseURL = process.env.BASE_URL || localBaseUrl;

export default defineConfig({
  testDir: './tests/e2e',
  testMatch: '**/*.spec.ts',
  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 2 : 0,
  workers: 2,
  reporter: process.env.CI
    ? [['dot'], ['github'], ['html', { open: 'never' }]]
    : [['list'], ['html', { open: 'never' }]],
  timeout: 45_000,
  expect: { timeout: 5_000 },
  use: {
    baseURL,
    navigationTimeout: 30_000,
    trace: 'on-first-retry',
    screenshot: 'only-on-failure',
    video: 'retain-on-failure',
  },
  projects: [
    {
      name: 'mobile-390',
      use: { browserName: 'chromium', viewport: { width: 390, height: 844 } },
    },
    {
      name: 'tablet-768',
      use: { browserName: 'chromium', viewport: { width: 768, height: 1024 } },
    },
    {
      name: 'desktop-1440',
      use: { browserName: 'chromium', viewport: { width: 1440, height: 900 } },
    },
  ],
  webServer: process.env.BASE_URL
    ? undefined
    : {
        command:
          "sh -c 'export DATABASE_PROVIDER=sqlite DATABASE_URL=file:data/playwright.db AUTH_SECRET=playwright-only-secret VITE_APP_URL=http://127.0.0.1:4173 PORT=4173 HOST=127.0.0.1 R2_PRIVATE_BUCKET=playwright-private R2_PRIVATE_ENDPOINT=http://127.0.0.1:4174 R2_PRIVATE_ACCESS_KEY=playwright-access R2_PRIVATE_SECRET_KEY=playwright-secret R2_PRIVATE_REGION=us-east-1 MEDIA_TEMP_DIR=data/playwright-media-temp MEDIA_CLAMAV_HOST=127.0.0.1 MEDIA_CLAMAV_PORT=3310 ASSIGNMENT_MEDIA_ACCESS_RATE_LIMIT=1000; node scripts/prepare-playwright-db.mjs && pnpm db:setup && pnpm db:push --force && pnpm rbac:init --admin-email=e2e-admin@fixture.test --admin-password=E2ePass!2026 && tsx scripts/prepare-playwright-seed.mts && pnpm build && node scripts/playwright-server.mjs'",
        url: localBaseUrl,
        reuseExistingServer: !process.env.CI,
        timeout: 120_000,
        stdout: 'pipe',
        stderr: 'pipe',
      },
});
