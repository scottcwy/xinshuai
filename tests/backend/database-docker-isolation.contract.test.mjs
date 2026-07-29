import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import test from 'node:test';

const read = (path) => readFileSync(path, 'utf8');

test('PostgreSQL is selected explicitly for the Docker build and runtime config', () => {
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
  assert.match(dockerfile, /^ARG DATABASE_PROVIDER$/m);
  assert.doesNotMatch(dockerfile, /ARG DATABASE_PROVIDER=/);
  assert.match(dbSetup, /process\.env\.DATABASE_PROVIDER \|\| 'postgres'/);
  assert.match(
    runtimeConfig,
    /database_provider: procEnv\.DATABASE_PROVIDER \?\? 'postgres'/
  );
  assert.doesNotMatch(drizzleConfig, /dialectMap\[provider\] \|\| 'sqlite'/);
  assert.match(drizzleConfig, /Unsupported database provider/);
});

test('prodlike Compose uses one explicit local project and fixed image names', () => {
  const compose = read('compose.prodlike.yml');
  const envExample = read('deploy/compose.env.example');
  const packageJson = read('package.json');

  assert.equal(existsSync('scripts/prodlike-compose-config.mjs'), true);
  assert.match(compose, /^name: \$\{COMPOSE_PROJECT_NAME:\?[^}]+\}$/m);
  assert.match(envExample, /^STARAIGC_ENV=local-prodlike$/m);
  assert.match(envExample, /^DOCKER_CONTEXT=desktop-linux$/m);
  assert.match(envExample, /^COMPOSE_PROJECT_NAME=staraigc-prodlike$/m);
  assert.match(envExample, /^APP_IMAGE=staraigc-app:prodlike$/m);
  assert.match(envExample, /^WORKER_IMAGE=staraigc-media-worker:prodlike$/m);
  assert.match(envExample, /^TOOLS_IMAGE=staraigc-tools:prodlike$/m);
  assert.match(envExample, /^COMPOSE_PULL_POLICY=never$/m);
  assert.match(compose, /STARAIGC_ENV: \$\{STARAIGC_ENV:\?[^}]+\}/);
  assert.match(compose, /BUILD_REVISION: \$\{BUILD_REVISION:\?[^}]+\}/);
  assert.match(compose, /NODE_IMAGE: \$\{NODE_IMAGE:\?[^}]+\}/);
  assert.match(compose, /PNPM_VERSION: \$\{PNPM_VERSION:\?[^}]+\}/);
  assert.match(compose, /PNPM_REGISTRY: \$\{PNPM_REGISTRY:\?[^}]+\}/);
  assert.doesNotMatch(compose, /\$\{NODE_IMAGE:-/);
  assert.doesNotMatch(compose, /\$\{PNPM_REGISTRY:-/);
  assert.doesNotMatch(compose, /platform: linux\/amd64/);
  assert.doesNotMatch(compose, /\$\{BUILD_REVISION:-/);
  assert.match(
    packageJson,
    /"ops:local:down": "node scripts\/prodlike-down\.mjs"/
  );
});

test('Compose environment comes from the explicit env file and rejects ambient overrides', async () => {
  const {
    assertLocalComposeEnvironment,
    getComposeCommand,
    getComposeEnvironment,
    validateComposeEnvironment,
  } = await import('../../scripts/prodlike-compose-config.mjs');

  const explicitEnvironment = getComposeEnvironment(
    'deploy/compose.env.example',
    {}
  );

  assert.equal(explicitEnvironment.COMPOSE_PROJECT_NAME, 'staraigc-prodlike');
  const explicitDatabaseUrl = new URL(explicitEnvironment.DATABASE_URL);
  assert.equal(explicitDatabaseUrl.protocol, 'postgres:');
  assert.equal(explicitDatabaseUrl.username, 'staraigc');
  assert.equal(explicitDatabaseUrl.password, 'local-prodlike-postgres-only');
  assert.equal(explicitDatabaseUrl.hostname, 'postgres');
  assert.equal(explicitDatabaseUrl.pathname, '/staraigc');
  assert.deepEqual(
    getComposeCommand('deploy/compose.env.example', explicitEnvironment),
    [
      '--context',
      'desktop-linux',
      'compose',
      '--project-name',
      'staraigc-prodlike',
      '--env-file',
      'deploy/compose.env.example',
      '-f',
      'compose.prodlike.yml',
      '--profile',
      'tools',
    ]
  );

  assert.throws(
    () =>
      getComposeEnvironment('deploy/compose.env.example', {
        DATABASE_URL: 'postgres://wrong@127.0.0.1:5432/wrong',
      }),
    /ambient environment variable DATABASE_URL/
  );
  assert.throws(
    () =>
      getComposeEnvironment('deploy/compose.env.example', {
        COMPOSE_PROJECT_NAME: 'another-project',
      }),
    /ambient environment variable COMPOSE_PROJECT_NAME/
  );
  assert.throws(
    () =>
      getComposeEnvironment('deploy/compose.env.example', {
        R2_PUBLIC_BUCKET: 'ambient-bucket',
      }),
    /ambient environment variable R2_PUBLIC_BUCKET/
  );
  assert.throws(
    () =>
      getComposeEnvironment('deploy/compose.env.example', {
        DOCKER_CONTEXT: 'default',
      }),
    /ambient environment variable DOCKER_CONTEXT/
  );
  assert.throws(
    () =>
      getComposeEnvironment('deploy/compose.env.example', {
        DOCKER_HOST: 'unix:///var/run/docker.sock',
      }),
    /ambient environment variable DOCKER_HOST/
  );

  assert.throws(() => {
    const wrongHostDatabaseUrl = new URL(explicitEnvironment.DATABASE_URL);
    wrongHostDatabaseUrl.hostname = '127.0.0.1';
    validateComposeEnvironment({
      ...explicitEnvironment,
      DATABASE_URL: wrongHostDatabaseUrl.toString(),
    });
  }, /DATABASE_URL must point to the Compose postgres service/);
  assert.throws(() => {
    const wrongDatabaseNameUrl = new URL(explicitEnvironment.DATABASE_URL);
    wrongDatabaseNameUrl.pathname = '/another_db';
    validateComposeEnvironment({
      ...explicitEnvironment,
      DATABASE_URL: wrongDatabaseNameUrl.toString(),
    });
  }, /DATABASE_URL database another_db must match POSTGRES_DB staraigc/);
  assert.throws(
    () =>
      assertLocalComposeEnvironment({
        ...explicitEnvironment,
        COMPOSE_PROJECT_NAME: 'another-project',
      }),
    /require COMPOSE_PROJECT_NAME=staraigc-prodlike/
  );
});
