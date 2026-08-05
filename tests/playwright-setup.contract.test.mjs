import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import test from 'node:test';

const read = (path) => readFileSync(path, 'utf8');

test('repository configures Playwright as a responsive and CLS quality gate', () => {
  assert.equal(existsSync('playwright.config.ts'), true);
  assert.equal(existsSync('tests/e2e/public-pages-quality.spec.ts'), true);
  assert.equal(existsSync('.github/workflows/playwright-quality.yml'), true);

  const packageJson = JSON.parse(read('package.json'));
  assert.equal(packageJson.scripts['test:e2e'], 'playwright test');
  assert.equal(
    packageJson.scripts['test:e2e:install'],
    'playwright install chromium'
  );
  assert.equal(
    typeof packageJson.devDependencies['@playwright/test'],
    'string'
  );

  const config = read('playwright.config.ts');
  assert.match(config, /name: 'mobile-390'/);
  assert.match(config, /name: 'tablet-768'/);
  assert.match(config, /name: 'desktop-1440'/);
  assert.match(config, /trace: 'on-first-retry'/);
  assert.match(config, /screenshot: 'only-on-failure'/);
  assert.ok(config.includes('R2_PRIVATE_ENDPOINT=http://127.0.0.1:4174'));
  assert.ok(config.includes('MEDIA_CLAMAV_HOST=127.0.0.1'));
  assert.match(
    config,
    /pnpm db:push --force && pnpm rbac:init --admin-email=e2e-admin@fixture.test --admin-password=E2ePass!2026 && tsx scripts\/prepare-playwright-seed.mts && pnpm build && node scripts\/playwright-server.mjs/
  );
  assert.match(config, /scripts\/playwright-server\.mjs/);

  const qualitySpec = read('tests/e2e/public-pages-quality.spec.ts');
  assert.match(qualitySpec, /scrollWidth/);
  assert.match(qualitySpec, /layout-shift/);
  assert.match(qualitySpec, /naturalWidth/);

  const workflow = read('.github/workflows/playwright-quality.yml');
  assert.match(workflow, /^name: playwright-quality$/m);
  assert.match(workflow, /^  pull_request:$/m);
  assert.match(workflow, /^    branches:\s*$/m);
  assert.match(workflow, /^      - main$/m);
  assert.match(workflow, /public-pages:/);
  assert.match(workflow, /pnpm test:e2e/);
  assert.match(workflow, /if: failure\(\)/);

  const gitignore = read('.gitignore');
  assert.match(gitignore, /^playwright-report\/$/m);
  assert.match(gitignore, /^test-results\/$/m);
});
