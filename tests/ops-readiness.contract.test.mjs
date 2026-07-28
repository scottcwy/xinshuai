import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import test from 'node:test';

const read = (path) => readFileSync(path, 'utf8');

test('repository exposes a separate deployment-readiness gate', () => {
  for (const path of [
    'playwright.ops.config.ts',
    'tests/ops/deployment-readiness.spec.ts',
    '.github/workflows/production-readiness.yml',
    'docs/backend/OPERATIONS_ACCEPTANCE.md',
  ]) {
    assert.equal(existsSync(path), true, `missing ${path}`);
  }

  const packageJson = JSON.parse(read('package.json'));
  assert.equal(
    packageJson.scripts['test:ops'],
    'playwright test --config=playwright.ops.config.ts'
  );

  const config = read('playwright.ops.config.ts');
  assert.match(config, /OPS_BASE_URL/);
  assert.doesNotMatch(config, /webServer/);
  assert.match(config, /ignoreHTTPSErrors: false/);

  const spec = read('tests/ops/deployment-readiness.spec.ts');
  assert.match(spec, /\/health\/live/);
  assert.match(spec, /\/health\/ready/);
  assert.match(spec, /\/health\/version/);
  assert.match(spec, /OPS_EXPECTED_REVISION/);
  assert.match(spec, /toEqual\(\{ revision: expectedRevision \}\)/);
  assert.match(spec, /strict-transport-security/);
  assert.match(spec, /content-security-policy/);
  assert.match(spec, /Cache-Control|cache-control/);

  const workflow = read('.github/workflows/production-readiness.yml');
  assert.match(workflow, /workflow_dispatch/);
  assert.match(workflow, /target_revision/);
  assert.match(
    workflow,
    /OPS_EXPECTED_REVISION: \$\{\{ inputs\.target_revision \}\}/
  );
  assert.match(workflow, /OPS_EXPECTED_REVISION/);
  assert.match(workflow, /environment:/);
  assert.match(workflow, /pnpm test:ops/);
  assert.match(workflow, /INTEGRATION_MEDIA_SMOKE: 'true'/);
  assert.match(workflow, /INTEGRATION_TEACHER_ISOLATION_SMOKE: 'true'/);
  assert.match(workflow, /pnpm integration:smoke/);
});

test('repository provides a production-like 4C8G compose rehearsal', () => {
  for (const path of [
    'compose.prodlike.yml',
    'deploy/Caddyfile',
    'deploy/compose.env.example',
    'scripts/prodlike-smoke.mjs',
  ]) {
    assert.equal(existsSync(path), true, `missing ${path}`);
  }

  const dockerfile = read('Dockerfile');
  assert.match(dockerfile, /AS tools/);
  assert.match(dockerfile, /AS worker/);
  assert.match(dockerfile, /apk add --no-cache ffmpeg/);

  const compose = read('compose.prodlike.yml');
  for (const service of [
    'caddy',
    'app',
    'media-worker',
    'postgres',
    'clamav',
  ]) {
    assert.match(compose, new RegExp(`^  ${service}:`, 'm'));
  }
  assert.match(compose, /127\.0\.0\.1/);
  assert.match(compose, /mem_limit/);
  assert.match(compose, /cpus/);

  const packageJson = JSON.parse(read('package.json'));
  assert.equal(
    packageJson.scripts['ops:local:smoke'],
    'node scripts/prodlike-smoke.mjs'
  );

  const smoke = read('scripts/prodlike-smoke.mjs');
  assert.match(smoke, /'app',\s*'media-worker'/);
  assert.match(smoke, /'--force-recreate',[\s\S]*'caddy'/);
});
