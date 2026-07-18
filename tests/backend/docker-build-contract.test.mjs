import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';

const root = path.resolve(import.meta.dirname, '../..');

test('Docker image workflow never pushes or copies production secrets from pull requests', async () => {
  const workflow = await fs.readFile(
    path.join(root, '.github/workflows/docker-build.yaml'),
    'utf8'
  );

  assert.match(workflow, /workflow_dispatch/);
  assert.match(
    workflow,
    /DATABASE_PROVIDER=postgres|DATABASE_PROVIDER: postgres/
  );
  assert.match(
    workflow,
    /push:\s*\$\{\{.*pull_request|if:.*event_name.*pull_request/s
  );
  assert.doesNotMatch(workflow, /ENV_PRODUCTION|\.env\.production/);
  assert.doesNotMatch(workflow, /push:\s*true\s*$/m);
});

test('Docker build context never includes the production environment file', async () => {
  const dockerignore = await fs.readFile(
    path.join(root, '.dockerignore'),
    'utf8'
  );

  assert.match(dockerignore, /^\.env\.\*$/m);
  assert.doesNotMatch(dockerignore, /!\.env\.production|\.env\.production/);
});

test('Dockerfile selects the database provider without a production env file', async () => {
  const dockerfile = await fs.readFile(path.join(root, 'Dockerfile'), 'utf8');

  assert.match(dockerfile, /ARG DATABASE_PROVIDER=sqlite/);
  assert.match(dockerfile, /ENV DATABASE_PROVIDER=\$\{DATABASE_PROVIDER\}/);
  assert.doesNotMatch(dockerfile, /\.env\.production/);
});
