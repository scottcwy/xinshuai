import { existsSync, readFileSync } from 'node:fs';
import { defineConfig } from '@playwright/test';

const localBaseUrl = 'http://127.0.0.1:4173';
const baseURL = process.env.BASE_URL || localBaseUrl;

// ---- E2E 数据库（PostgreSQL）----
// e2e 固定使用独立 postgres 库（默认 xinshu_e2e），不再使用 sqlite：
// 避免 db:setup 把 src/config/db/schema.ts 覆盖成 sqlite 方言而污染 dev 服务器。
// 优先级：E2E_DATABASE_URL（CI 显式传入）> 从 .env.local 的 DATABASE_URL 派生
// （同 host/user/password，仅库名替换为 xinshu_e2e，不硬编码密码）。
function loadEnvFile(filePath: string) {
  if (!existsSync(filePath)) return;
  const content = readFileSync(filePath, 'utf-8');
  for (const line of content.split('\n')) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eq = trimmed.indexOf('=');
    if (eq === -1) continue;
    const key = trimmed.slice(0, eq).trim();
    let value = trimmed.slice(eq + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    if (!process.env[key]) process.env[key] = value;
  }
}

function resolveE2eDatabaseUrl() {
  if (process.env.E2E_DATABASE_URL) return process.env.E2E_DATABASE_URL;
  loadEnvFile('.env.local');
  const devUrl = process.env.DATABASE_URL;
  if (!devUrl) {
    throw new Error(
      'E2E_DATABASE_URL 未设置，且 .env.local 无 DATABASE_URL；无法派生 e2e postgres 库地址'
    );
  }
  const url = new URL(devUrl);
  url.pathname = '/xinshu_e2e';
  return url.toString();
}

const e2eDatabaseUrl = resolveE2eDatabaseUrl();
const e2eDatabaseName = new URL(e2eDatabaseUrl).pathname.slice(1);
if (!e2eDatabaseName) {
  throw new Error(
    'E2E_DATABASE_URL 缺少数据库名（如 postgres://…/xinshu_e2e）'
  );
}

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
          'sh -c \'export DATABASE_PROVIDER=postgres DATABASE_URL="$E2E_DATABASE_URL" AUTH_SECRET=playwright-only-secret VITE_APP_URL=http://127.0.0.1:4173 PORT=4173 HOST=127.0.0.1 R2_PRIVATE_BUCKET=playwright-private R2_PRIVATE_ENDPOINT=http://127.0.0.1:4174 R2_PRIVATE_ACCESS_KEY=playwright-access R2_PRIVATE_SECRET_KEY=playwright-secret R2_PRIVATE_REGION=us-east-1 MEDIA_TEMP_DIR=data/playwright-media-temp MEDIA_CLAMAV_HOST=127.0.0.1 MEDIA_CLAMAV_PORT=3310 ASSIGNMENT_MEDIA_ACCESS_RATE_LIMIT=1000; node scripts/prepare-playwright-db.mjs && pnpm db:setup && pnpm db:push --force && pnpm rbac:init --admin-email=e2e-admin@fixture.test --admin-password=E2ePass!2026 && tsx scripts/prepare-playwright-seed.mts && pnpm build && node scripts/playwright-server.mjs\'',
        env: {
          E2E_DATABASE_URL: e2eDatabaseUrl,
          E2E_DATABASE_NAME: e2eDatabaseName,
        },
        url: localBaseUrl,
        reuseExistingServer: !process.env.CI,
        timeout: 120_000,
        stdout: 'pipe',
        stderr: 'pipe',
      },
});
