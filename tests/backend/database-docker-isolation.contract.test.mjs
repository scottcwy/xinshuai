import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import test from 'node:test';

const read = (path) => readFileSync(path, 'utf8');

test('PostgreSQL is the default database provider across runtime and build config', () => {
  const envExample = read('.env.example');
  const drizzleConfig = read('drizzle.config.ts');
  const dockerfile = read('Dockerfile');
  const dbSetup = read('scripts/db-setup.mjs');
  const runtimeConfig = read('src/config/index.ts');

  assert.match(envExample, /^DATABASE_PROVIDER=postgres$/m);
  assert.match(
    drizzleConfig,
    /process\.env\.DATABASE_PROVIDER \|\| 'postgres'/
  );
  assert.match(dockerfile, /ARG DATABASE_PROVIDER=postgres/);
  assert.match(dbSetup, /process\.env\.DATABASE_PROVIDER \|\| 'postgres'/);
  assert.match(
    runtimeConfig,
    /database_provider: procEnv\.DATABASE_PROVIDER \?\? 'postgres'/
  );
  assert.doesNotMatch(drizzleConfig, /dialectMap\[provider\] \|\| 'sqlite'/);
  assert.match(drizzleConfig, /Unsupported database provider/);
});

test('prodlike Compose uses worktree-isolated names instead of shared static defaults', () => {
  const compose = read('compose.prodlike.yml');
  const packageJson = read('package.json');

  assert.equal(existsSync('scripts/prodlike-compose-config.mjs'), true);
  assert.doesNotMatch(
    compose,
    /^name: \$\{COMPOSE_PROJECT_NAME:-staraigc-prodlike\}$/m
  );
  assert.doesNotMatch(compose, /staraigc-app:prodlike/);
  assert.doesNotMatch(compose, /staraigc-media-worker:prodlike/);
  assert.doesNotMatch(compose, /staraigc-tools:prodlike/);
  assert.match(
    packageJson,
    /"ops:local:down": "node scripts\/prodlike-down\.mjs"/
  );
});

test('worktree Compose naming is stable, distinct, and explicitly overridable', async () => {
  const { getComposeEnvironment, getWorktreeIdentity } =
    await import('../../scripts/prodlike-compose-config.mjs');

  const first = getWorktreeIdentity('/tmp/shipany-worktree-a');
  const same = getWorktreeIdentity('/tmp/shipany-worktree-a');
  const second = getWorktreeIdentity('/tmp/shipany-worktree-b');
  const generatedEnvironment = getComposeEnvironment('/tmp/shipany-worktree-a');

  assert.deepEqual(first, same);
  assert.notEqual(first.projectName, second.projectName);
  assert.match(first.projectName, /^[a-z0-9][a-z0-9_-]{0,62}$/);
  assert.equal(
    generatedEnvironment.APP_IMAGE,
    `${first.projectName}-app:prodlike`
  );
  assert.equal(generatedEnvironment.COMPOSE_PULL_POLICY, 'never');
  assert.equal(
    getComposeEnvironment('/tmp/shipany-worktree-a', {
      COMPOSE_PROJECT_NAME: 'explicit-project',
      APP_IMAGE: 'registry.example/app:sha-test',
      WORKER_IMAGE: 'registry.example/worker:sha-test',
      TOOLS_IMAGE: 'registry.example/tools:sha-test',
    }).COMPOSE_PROJECT_NAME,
    'explicit-project'
  );
  assert.equal(
    getComposeEnvironment('/tmp/shipany-worktree-a', {
      COMPOSE_PROJECT_NAME: 'explicit-project',
      APP_IMAGE: 'registry.example/app:sha-test',
      WORKER_IMAGE: 'registry.example/worker:sha-test',
      TOOLS_IMAGE: 'registry.example/tools:sha-test',
    }).APP_IMAGE,
    'registry.example/app:sha-test'
  );
});
