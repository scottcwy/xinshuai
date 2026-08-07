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
  assert.equal(
    (
      compose.match(
        /pull_policy: \$\{COMPOSE_PULL_POLICY:\?COMPOSE_PULL_POLICY is required\}/g
      ) ?? []
    ).length,
    6,
    'every Compose service must use the explicit pull policy'
  );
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

test('verify migrates PostgreSQL before running database-backed checks', () => {
  const packageJson = JSON.parse(read('package.json'));
  const verify = packageJson.scripts.verify;

  assert.equal(typeof verify, 'string');
  assert.ok(verify.indexOf('pnpm db:verify') < verify.indexOf('pnpm check'));
});

test('Compose environment comes from the explicit env file and rejects ambient overrides', async () => {
  const {
    assertCanonicalLocalWorktree,
    assertLocalComposeEnvironment,
    getComposeCommand,
    getComposeEnvironment,
    getDockerInfoCommand,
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
  assert.throws(() => {
    const wrongCredentialsUrl = new URL(explicitEnvironment.DATABASE_URL);
    wrongCredentialsUrl.username = 'another_user';
    validateComposeEnvironment({
      ...explicitEnvironment,
      DATABASE_URL: wrongCredentialsUrl.toString(),
    });
  }, /DATABASE_URL user must match POSTGRES_USER staraigc/);
  assert.throws(() => {
    const wrongPortUrl = new URL(explicitEnvironment.DATABASE_URL);
    wrongPortUrl.port = '55432';
    validateComposeEnvironment({
      ...explicitEnvironment,
      DATABASE_URL: wrongPortUrl.toString(),
    });
  }, /DATABASE_URL must use the Compose PostgreSQL port 5432/);
  assert.throws(
    () =>
      assertLocalComposeEnvironment({
        ...explicitEnvironment,
        COMPOSE_PROJECT_NAME: 'another-project',
      }),
    /require COMPOSE_PROJECT_NAME=staraigc-prodlike/
  );
  assert.deepEqual(getDockerInfoCommand(explicitEnvironment), [
    '--context',
    'desktop-linux',
    'info',
  ]);
  assert.doesNotThrow(() => assertCanonicalLocalWorktree('/repo', '/repo'));
  assert.throws(
    () => assertCanonicalLocalWorktree('/repo/worktree', '/repo'),
    /must run from the canonical worktree/
  );
});

test('backend tests use a dedicated explicit database environment', () => {
  const packageJson = read('package.json');
  const portableTestRunner = read('scripts/test-suite.mjs');

  assert.match(
    packageJson,
    /"test:backend": "node scripts\/backend-test\.mjs"/
  );
  assert.equal(
    existsSync('scripts/backend-test.mjs'),
    true,
    'backend tests must use the isolated runner'
  );
  assert.equal(
    existsSync('deploy/backend-test.env.example'),
    true,
    'backend tests must have an explicit environment template'
  );
  assert.match(packageJson, /"test": "node scripts\/test-suite\.mjs"/);
  assert.match(
    portableTestRunner,
    /BACKEND_TEST_ROOT|tests\/backend\//,
    'ordinary tests must define a backend test boundary'
  );

  const backendTestEnvironment = read('deploy/backend-test.env.example');
  const fixedBackendTestValues = {
    BACKEND_TEST_COMPOSE_ENV_FILE: 'deploy/compose.env.example',
    BACKEND_TEST_COMPOSE_PROJECT: 'staraigc-prodlike',
    BACKEND_TEST_DOCKER_CONTEXT: 'desktop-linux',
    BACKEND_TEST_POSTGRES_SERVICE: 'postgres',
    BACKEND_TEST_TOOLS_SERVICE: 'migrate',
    BACKEND_TEST_DATABASE: 'staraigc_backend_test',
    BACKEND_TEST_DATABASE_URL:
      'postgres://staraigc@postgres:5432/staraigc_backend_test',
    BACKEND_TEST_MEDIA_TEMP_DIR: '/opt/staraigc/tmp/media',
    BACKEND_TEST_ACTOR_ID: 'backend-test-actor',
    BACKEND_TEST_ACTOR_EMAIL: 'backend-test-actor@backend-test.invalid',
  };
  for (const [key, value] of Object.entries(fixedBackendTestValues)) {
    assert.match(
      backendTestEnvironment,
      new RegExp(
        `^${key}=${value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`,
        'm'
      ),
      `${key} must be fixed explicitly`
    );
  }

  const runner = read('scripts/backend-test.mjs');
  assert.match(
    runner,
    /const envFile = DEFAULT_ENV_FILE;/,
    'backend tests must use the fixed environment file'
  );
  assert.doesNotMatch(
    runner,
    /BACKEND_TEST_ENV_FILE \|\|/,
    'backend tests must not select an environment file implicitly'
  );
  assert.match(
    runner,
    /getDockerInfoCommand|docker.*info/s,
    'backend tests must verify the fixed Docker context before Compose'
  );
  assert.match(
    runner,
    /'up'[\s\S]*'--wait'/,
    'backend tests must start the fixed PostgreSQL service when needed'
  );
  assert.match(
    runner,
    /'build'[\s\S]*BACKEND_TEST_TOOLS_SERVICE/,
    'backend tests must build the tools image from the current worktree'
  );
  assert.match(
    runner,
    /drizzle-kit.*migrate/s,
    'backend tests must migrate the isolated database before running'
  );
  assert.match(
    runner,
    /MEDIA_TEMP_DIR/,
    'backend tests must inject a writable media temp directory'
  );
  assert.doesNotMatch(
    runner,
    /--tmpfs|127\.0\.0\.1:55432|postgres:\/\/localhost/s,
    'backend tests must not create or fall back to a temporary host database'
  );
  assert.match(
    runner,
    /CREATE TABLE|INSERT INTO.*user/s,
    'backend tests must seed the explicit actor fixture'
  );

  const runTestsStart = runner.indexOf('function runTests()');
  const runTestsBody = runner.slice(runTestsStart);
  const perFilePreparation = [
    'resetBackendTestSchema()',
    'runDatabaseMigrations()',
    'runRbacInit()',
    'seedBackendTestFixtures()',
  ];
  assert.ok(runTestsStart >= 0, 'backend runner must define runTests');
  assert.match(
    runTestsBody,
    /for \(const testFile of testFiles\) \{[\s\S]*prepareBackendTestDatabase\(\);[\s\S]*const result = runCompose\(/,
    'each backend file must prepare its database before spawning the file'
  );
  for (const call of perFilePreparation) {
    assert.match(
      runner,
      new RegExp(
        `function prepareBackendTestDatabase\\(\\) \\{[\\s\\S]*${call}`
      ),
      `${call} must be part of the per-file database preparation`
    );
  }
  const executionStart = runner.indexOf(
    'assertDockerContextIsAvailable();',
    runTestsStart
  );
  assert.doesNotMatch(
    runner.slice(runTestsStart, executionStart),
    /resetBackendTestSchema\(\)|runDatabaseMigrations\(\)|runRbacInit\(\)|seedBackendTestFixtures\(\)/,
    'database preparation must not be invoked as one shared setup before the file loop'
  );

  assert.doesNotMatch(
    portableTestRunner,
    /DATABASE_TEST_FILES/,
    'ordinary tests must not maintain a partial backend exclusion list'
  );
  assert.match(
    portableTestRunner,
    /startsWith\(BACKEND_TEST_ROOT\)/,
    'ordinary tests must skip every backend test file'
  );

  for (const file of [
    'tests/backend/inquiry-concurrency.test.mjs',
    'tests/backend/site-content-concurrency.test.mjs',
  ]) {
    assert.doesNotMatch(
      read(file),
      /DATABASE_URL not set - requires real PostgreSQL/,
      `${file} must not silently skip without DATABASE_URL`
    );
    assert.match(
      read(file),
      /assertDedicatedDatabaseTestRuntime\(\)/,
      `${file} must require the dedicated backend test runtime`
    );
    assert.doesNotMatch(
      read(file),
      /if \(!process\.env\.DATABASE_URL\)[\s\S]*?postgres:\/\/127\.0\.0\.1:5432\/staraigc_dev/,
      `${file} must not fall back to a host database`
    );
  }
});
