import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';

const root = path.resolve(import.meta.dirname, '../..');

async function read(relativePath) {
  return fs.readFile(path.join(root, relativePath), 'utf8');
}

async function exists(relativePath) {
  await fs.access(path.join(root, relativePath));
}

test('health endpoints expose liveness and non-leaking readiness checks', async () => {
  await exists('src/routes/health/live.ts');
  await exists('src/routes/health/ready.ts');
  await exists('src/routes/health/version.ts');

  const live = await read('src/routes/health/live.ts');
  const ready = await read('src/routes/health/ready.ts');
  const version = await read('src/routes/health/version.ts');
  const deployment = await read('docs/backend/DEPLOYMENT.md');
  const dockerfile = await read('Dockerfile');
  const ciWorkflow = await read('.github/workflows/backend-quality.yml');
  const compose = await read('compose.prodlike.yml');

  assert.match(live, /createFileRoute\('\/health\/live'\)/);
  assert.match(live, /status.*200|Response\.json/);
  assert.match(ready, /createFileRoute\('\/health\/ready'\)/);
  assert.match(ready, /db\(\)|execute/);
  assert.match(ready, /503/);
  assert.match(ready, /not_ready|内部错误|error/i);
  assert.match(ready, /Cache-Control.*no-store|no-store.*Cache-Control/s);
  assert.match(version, /health\/version/);
  assert.match(version, /BUILD_REVISION/);
  assert.match(version, /revision/);
  assert.match(version, /503/);
  assert.match(version, /Cache-Control.*no-store|no-store.*Cache-Control/s);
  assert.match(deployment, /\/health\/live.*\/health\/ready/s);
  assert.match(deployment, /\/health\/version/);
  assert.match(deployment, /BUILD_REVISION/);
  assert.match(dockerfile, /ARG BUILD_REVISION/);
  assert.match(dockerfile, /ENV BUILD_REVISION/);
  assert.match(ciWorkflow, /BUILD_REVISION=\$\{\{ github\.sha \}\}/);
  assert.match(compose, /BUILD_REVISION/);
});
