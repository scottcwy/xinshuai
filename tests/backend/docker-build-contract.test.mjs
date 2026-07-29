import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';

const root = path.resolve(import.meta.dirname, '../..');

test('Docker image workflow publishes only after the shared quality gate', async () => {
  const workflow = await fs.readFile(
    path.join(root, '.github/workflows/backend-quality.yml'),
    'utf8'
  );

  assert.match(workflow, /needs:\s*quality/);
  assert.match(
    workflow,
    /DATABASE_PROVIDER=postgres|DATABASE_PROVIDER: postgres/
  );
  assert.match(
    workflow,
    /push:\s*\$\{\{.*pull_request|if:.*event_name.*pull_request/s
  );
  for (const target of ['runner', 'worker', 'tools']) {
    assert.match(workflow, new RegExp(`target: ${target}|- ${target}`));
  }
  assert.match(workflow, /target:\s*\$\{\{ matrix\.target \}\}/);
  assert.doesNotMatch(workflow, /ENV_PRODUCTION|\.env\.production/);
  assert.doesNotMatch(workflow, /push:\s*true\s*$/m);
  await assert.rejects(
    fs.access(path.join(root, '.github/workflows/docker-build.yaml')),
    { code: 'ENOENT' }
  );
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
  const workflow = await fs.readFile(
    path.join(root, '.github/workflows/backend-quality.yml'),
    'utf8'
  );

  assert.match(dockerfile, /^ARG NODE_IMAGE$/m);
  assert.match(dockerfile, /^ARG PNPM_VERSION$/m);
  assert.match(dockerfile, /^ARG DATABASE_PROVIDER$/m);
  assert.match(dockerfile, /^ARG PNPM_REGISTRY$/m);
  assert.match(dockerfile, /^ARG VITE_APP_URL$/m);
  assert.doesNotMatch(
    dockerfile,
    /^ARG (NODE_IMAGE|PNPM_VERSION|DATABASE_PROVIDER|PNPM_REGISTRY|VITE_APP_URL)=/m
  );
  assert.match(dockerfile, /ENV DATABASE_PROVIDER=\$\{DATABASE_PROVIDER\}/);
  assert.match(dockerfile, /^ARG BUILD_REVISION$/m);
  assert.doesNotMatch(dockerfile, /ARG BUILD_REVISION=local/);
  assert.match(dockerfile, /RUN test -n "\$BUILD_REVISION"/);
  assert.match(dockerfile, /RUN test -n "\$DATABASE_PROVIDER"/);
  assert.match(
    dockerfile,
    /RUN test -n "\$DATABASE_PROVIDER" && test -n "\$PNPM_REGISTRY"/
  );
  assert.match(
    dockerfile,
    /RUN test -n "\$BUILD_REVISION" && test -n "\$VITE_APP_URL"/
  );
  assert.match(dockerfile, /npm install --global pnpm@\$\{PNPM_VERSION\}/);
  assert.doesNotMatch(dockerfile, /corepack prepare/);
  assert.match(dockerfile, /FROM deps AS tools/);
  assert.match(dockerfile, /FROM media-runtime AS runner/);
  assert.match(dockerfile, /FROM media-runtime AS worker/);
  assert.match(dockerfile, /COPY --from=builder[^\n]*\/app\/\.output/);
  assert.match(dockerfile, /COPY --from=tools[^\n]*node_modules/);
  assert.doesNotMatch(dockerfile, /\.env\.production/);
  for (const buildArg of [
    'NODE_IMAGE',
    'PNPM_VERSION',
    'DATABASE_PROVIDER',
    'PNPM_REGISTRY',
    'BUILD_REVISION',
    'VITE_APP_URL',
  ]) {
    assert.match(
      workflow,
      new RegExp(`${buildArg}=(?:\\$\\{\\{[^}]+\\}\\}|[^\\n]+)`)
    );
  }
});
