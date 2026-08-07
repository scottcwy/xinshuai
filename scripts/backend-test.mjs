import { spawnSync } from 'node:child_process';
import { readdirSync } from 'node:fs';
import { resolve } from 'node:path';

import {
  assertCanonicalLocalWorktree,
  assertLocalComposeEnvironment,
  getCommandEnvironment,
  getComposeCommand,
  getComposeEnvironment,
  getDockerInfoCommand,
  readEnvFile,
} from './prodlike-compose-config.mjs';

const DEFAULT_ENV_FILE = 'deploy/backend-test.env.example';
const REQUIRED_KEYS = [
  'BACKEND_TEST_COMPOSE_ENV_FILE',
  'BACKEND_TEST_COMPOSE_PROJECT',
  'BACKEND_TEST_DOCKER_CONTEXT',
  'BACKEND_TEST_POSTGRES_SERVICE',
  'BACKEND_TEST_TOOLS_SERVICE',
  'BACKEND_TEST_DATABASE',
  'BACKEND_TEST_DATABASE_URL',
  'BACKEND_TEST_MEDIA_TEMP_DIR',
  'BACKEND_TEST_ACTOR_ID',
  'BACKEND_TEST_ACTOR_EMAIL',
];

const ambientBackendTestKeys = [
  ...REQUIRED_KEYS,
  'BACKEND_TEST_ENV_FILE',
].filter((key) => Object.prototype.hasOwnProperty.call(process.env, key));
if (ambientBackendTestKeys.length > 0) {
  throw new Error(
    `Unset ambient environment variable ${ambientBackendTestKeys.join(', ')}; backend test values must come only from ${DEFAULT_ENV_FILE}`
  );
}

const envFile = DEFAULT_ENV_FILE;
const config = readEnvFile(envFile);

for (const key of REQUIRED_KEYS) {
  if (!config[key]?.trim()) {
    throw new Error(`Backend test env file requires ${key}: ${envFile}`);
  }
}

const composeEnvironment = getComposeEnvironment(
  config.BACKEND_TEST_COMPOSE_ENV_FILE,
  process.env
);
assertLocalComposeEnvironment(composeEnvironment);
assertCanonicalLocalWorktree(process.cwd());

const FIXED_BACKEND_TEST_VALUES = {
  BACKEND_TEST_COMPOSE_ENV_FILE: 'deploy/compose.env.example',
  BACKEND_TEST_COMPOSE_PROJECT: 'staraigc-prodlike',
  BACKEND_TEST_DOCKER_CONTEXT: 'desktop-linux',
  BACKEND_TEST_POSTGRES_SERVICE: 'postgres',
  BACKEND_TEST_TOOLS_SERVICE: 'migrate',
  BACKEND_TEST_DATABASE: 'staraigc_backend_test',
  BACKEND_TEST_DATABASE_URL:
    'postgres://staraigc@postgres:5432/staraigc_backend_test',
  BACKEND_TEST_MEDIA_TEMP_DIR: '/opt/staraigc/tmp/media',
};
for (const [key, expected] of Object.entries(FIXED_BACKEND_TEST_VALUES)) {
  if (config[key] !== expected) {
    throw new Error(
      `Backend test ${key} must be fixed to ${expected}, got ${config[key] || '<empty>'}`
    );
  }
}

if (
  config.BACKEND_TEST_COMPOSE_PROJECT !==
  composeEnvironment.COMPOSE_PROJECT_NAME
) {
  throw new Error(
    `Backend test Compose project must match ${composeEnvironment.COMPOSE_PROJECT_NAME}`
  );
}

if (config.BACKEND_TEST_DOCKER_CONTEXT !== composeEnvironment.DOCKER_CONTEXT) {
  throw new Error(
    `Backend test Docker context must match ${composeEnvironment.DOCKER_CONTEXT}`
  );
}

if (config.BACKEND_TEST_DOCKER_CONTEXT !== 'desktop-linux') {
  throw new Error(
    `Backend tests are fixed to desktop-linux, got ${config.BACKEND_TEST_DOCKER_CONTEXT}`
  );
}

if (!/^[a-z][a-z0-9_-]*$/.test(config.BACKEND_TEST_DATABASE)) {
  throw new Error(
    `Invalid BACKEND_TEST_DATABASE=${config.BACKEND_TEST_DATABASE}`
  );
}

if (!/^[a-z][a-z0-9_-]*$/.test(config.BACKEND_TEST_POSTGRES_SERVICE)) {
  throw new Error(
    `Invalid BACKEND_TEST_POSTGRES_SERVICE=${config.BACKEND_TEST_POSTGRES_SERVICE}`
  );
}

if (!/^[a-z][a-z0-9_-]*$/.test(config.BACKEND_TEST_TOOLS_SERVICE)) {
  throw new Error(
    `Invalid BACKEND_TEST_TOOLS_SERVICE=${config.BACKEND_TEST_TOOLS_SERVICE}`
  );
}

if (!config.BACKEND_TEST_MEDIA_TEMP_DIR.startsWith('/')) {
  throw new Error(
    `Backend test MEDIA_TEMP_DIR must be an absolute container path, got ${config.BACKEND_TEST_MEDIA_TEMP_DIR}`
  );
}

if (!/^[a-zA-Z0-9][a-zA-Z0-9_.-]*$/.test(config.BACKEND_TEST_ACTOR_ID)) {
  throw new Error(
    `Invalid BACKEND_TEST_ACTOR_ID=${config.BACKEND_TEST_ACTOR_ID}`
  );
}

if (
  !/^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+$/.test(config.BACKEND_TEST_ACTOR_EMAIL)
) {
  throw new Error(
    `Invalid BACKEND_TEST_ACTOR_EMAIL=${config.BACKEND_TEST_ACTOR_EMAIL}`
  );
}

let databaseUrl;
try {
  databaseUrl = new URL(config.BACKEND_TEST_DATABASE_URL);
} catch {
  throw new Error('BACKEND_TEST_DATABASE_URL must be a valid PostgreSQL URL');
}

if (!['postgres:', 'postgresql:'].includes(databaseUrl.protocol)) {
  throw new Error('BACKEND_TEST_DATABASE_URL must use PostgreSQL');
}

if (databaseUrl.hostname !== 'postgres') {
  throw new Error(
    `BACKEND_TEST_DATABASE_URL must point to the Compose postgres service, got ${databaseUrl.hostname || '<missing>'}`
  );
}

const databaseName = decodeURIComponent(
  databaseUrl.pathname.replace(/^\//, '')
);
if (databaseName !== config.BACKEND_TEST_DATABASE) {
  throw new Error(
    `BACKEND_TEST_DATABASE_URL database ${databaseName || '<missing>'} must match BACKEND_TEST_DATABASE ${config.BACKEND_TEST_DATABASE}`
  );
}

const databaseUser = decodeURIComponent(databaseUrl.username);
const databasePassword = decodeURIComponent(databaseUrl.password);
if (databaseUser !== composeEnvironment.POSTGRES_USER) {
  throw new Error(
    'BACKEND_TEST_DATABASE_URL user must match the explicit Compose PostgreSQL user'
  );
}
if (
  databasePassword &&
  databasePassword !== composeEnvironment.POSTGRES_PASSWORD
) {
  throw new Error(
    'BACKEND_TEST_DATABASE_URL password must match the explicit Compose PostgreSQL password'
  );
}

const runtimeDatabaseUrl = new URL(config.BACKEND_TEST_DATABASE_URL);
runtimeDatabaseUrl.username = composeEnvironment.POSTGRES_USER;
runtimeDatabaseUrl.password = composeEnvironment.POSTGRES_PASSWORD;
const runtimeDatabaseUrlValue = runtimeDatabaseUrl.toString();
const testCommandEnvironment = getCommandEnvironment(composeEnvironment, {
  DATABASE_URL: runtimeDatabaseUrlValue,
});

const composeCommand = getComposeCommand(
  config.BACKEND_TEST_COMPOSE_ENV_FILE,
  composeEnvironment
);
const commandEnvironment = getCommandEnvironment(composeEnvironment);

function runCompose(args, options = {}) {
  const result = spawnSync('docker', [...composeCommand, ...args], {
    cwd: process.cwd(),
    env: options.env || commandEnvironment,
    stdio: options.stdio || 'inherit',
    encoding: 'utf8',
  });

  if (result.error) throw result.error;
  if (result.status !== 0 && !options.allowFailure) {
    throw new Error(
      `fixed backend Docker command failed with status ${result.status}`
    );
  }
  return result;
}

function assertDockerContextIsAvailable() {
  const result = spawnSync('docker', getDockerInfoCommand(composeEnvironment), {
    env: commandEnvironment,
    stdio: 'pipe',
    encoding: 'utf8',
  });

  if (result.error || result.status !== 0) {
    const details = result.error?.message || result.stderr?.trim() || '';
    throw new Error(
      `Docker context ${composeEnvironment.DOCKER_CONTEXT} is unavailable; host database fallback is forbidden${details ? `: ${details}` : ''}`
    );
  }
}

function testRuntimeEnvironment() {
  return {
    NODE_ENV: 'test',
    DATABASE_PROVIDER: 'postgres',
    DATABASE_URL: runtimeDatabaseUrl.toString(),
    DB_SCHEMA: 'public',
    DB_SINGLETON_ENABLED: 'true',
    DB_MAX_CONNECTIONS: '10',
    AUTH_URL: 'http://127.0.0.1:3000',
    AUTH_SECRET: 'backend-test-only-secret',
    VITE_APP_URL: 'http://127.0.0.1:3000',
    MEDIA_TEMP_DIR: config.BACKEND_TEST_MEDIA_TEMP_DIR,
    BACKEND_TEST_ACTOR_ID: config.BACKEND_TEST_ACTOR_ID,
  };
}

function runtimeEnvArguments() {
  return Object.entries(testRuntimeEnvironment()).flatMap(([key, value]) =>
    key === 'DATABASE_URL' ? ['--env', key] : ['--env', `${key}=${value}`]
  );
}

function testSupportVolumeArguments() {
  return [
    '--volume',
    `${resolve('docs')}:/app/docs:ro`,
    '--volume',
    `${resolve('.claude')}:/app/.claude:ro`,
    '--volume',
    `${resolve('.github')}:/app/.github:ro`,
    '--volume',
    `${resolve('.git')}:/app/.git:ro`,
    '--volume',
    `${resolve('deploy/backend-test.env.example')}:/app/deploy/backend-test.env.example:ro`,
  ];
}

function runPostgres(args, options = {}) {
  return runCompose(
    [
      'exec',
      '-T',
      config.BACKEND_TEST_POSTGRES_SERVICE,
      'psql',
      '--no-password',
      '--no-psqlrc',
      '--username',
      composeEnvironment.POSTGRES_USER,
      ...args,
    ],
    options
  );
}

function assertPostgresIsReady() {
  const result = runCompose(
    [
      'exec',
      '-T',
      config.BACKEND_TEST_POSTGRES_SERVICE,
      'pg_isready',
      '--username',
      composeEnvironment.POSTGRES_USER,
      '--dbname',
      composeEnvironment.POSTGRES_DB,
    ],
    { allowFailure: true, stdio: 'pipe' }
  );
  if (result.status !== 0) {
    throw new Error(
      `fixed Compose PostgreSQL service ${config.BACKEND_TEST_POSTGRES_SERVICE} is not ready`
    );
  }
}

function ensureBackendTestDatabase() {
  const result = runPostgres(
    [
      '--dbname',
      'postgres',
      '--tuples-only',
      '--no-align',
      '--command',
      `SELECT 1 FROM pg_database WHERE datname = '${config.BACKEND_TEST_DATABASE}'`,
    ],
    { stdio: 'pipe' }
  );

  if (result.stdout.trim().split(/\s+/).includes('1')) return;

  runPostgres([
    '--dbname',
    'postgres',
    '--command',
    `CREATE DATABASE "${config.BACKEND_TEST_DATABASE}"`,
  ]);
}

function resetBackendTestSchema() {
  runPostgres([
    '--dbname',
    config.BACKEND_TEST_DATABASE,
    '--command',
    'DROP SCHEMA public CASCADE; CREATE SCHEMA public; DROP SCHEMA IF EXISTS drizzle CASCADE;',
  ]);
}

function seedBackendTestFixtures() {
  runPostgres([
    '--dbname',
    config.BACKEND_TEST_DATABASE,
    '--command',
    [
      'INSERT INTO "user" ("id", "name", "email")',
      `VALUES ('${config.BACKEND_TEST_ACTOR_ID}', 'Backend Test Actor', '${config.BACKEND_TEST_ACTOR_EMAIL}')`,
      'ON CONFLICT ("id") DO NOTHING;',
    ].join(' '),
  ]);
}

function runDatabaseMigrations() {
  const result = runCompose(
    [
      'run',
      '--rm',
      '--no-deps',
      ...testSupportVolumeArguments(),
      ...runtimeEnvArguments(),
      config.BACKEND_TEST_TOOLS_SERVICE,
      'pnpm',
      'exec',
      'drizzle-kit',
      'migrate',
      '--config=drizzle.config.ts',
    ],
    { allowFailure: true, env: testCommandEnvironment }
  );

  if (result.status !== 0) {
    throw new Error(
      `fixed backend test database migration failed with status ${result.status}`
    );
  }
}

function runRbacInit() {
  const result = runCompose(
    [
      'run',
      '--rm',
      '--no-deps',
      ...testSupportVolumeArguments(),
      ...runtimeEnvArguments(),
      config.BACKEND_TEST_TOOLS_SERVICE,
      'pnpm',
      'exec',
      'tsx',
      'scripts/init-rbac.ts',
    ],
    { allowFailure: true, env: testCommandEnvironment }
  );

  if (result.status !== 0) {
    throw new Error(
      'fixed backend test database rbac:init failed with status ' +
        result.status
    );
  }
}

function prepareBackendTestDatabase() {
  console.log('Preparing a clean backend test database...');
  resetBackendTestSchema();
  runDatabaseMigrations();
  runRbacInit();
  seedBackendTestFixtures();
}

function runTests() {
  const testFiles = readdirSync(resolve('tests/backend'))
    .filter((file) => file.endsWith('.test.mjs'))
    .sort()
    .map((file) => `/app/tests/backend/${file}`);

  let exitCode = 0;
  for (const testFile of testFiles) {
    console.log(`\nRunning backend test file: ${testFile}`);
    prepareBackendTestDatabase();
    const result = runCompose(
      [
        'run',
        '--rm',
        '--no-deps',
        ...testSupportVolumeArguments(),
        ...runtimeEnvArguments(),
        config.BACKEND_TEST_TOOLS_SERVICE,
        'pnpm',
        'exec',
        'tsx',
        '--test',
        testFile,
      ],
      { allowFailure: true, env: testCommandEnvironment }
    );
    if ((result.status ?? 1) !== 0) exitCode = result.status ?? 1;
  }

  return exitCode;
}

assertDockerContextIsAvailable();
runCompose(['config', '--quiet']);
runCompose([
  'up',
  '-d',
  '--wait',
  '--wait-timeout',
  '600',
  config.BACKEND_TEST_POSTGRES_SERVICE,
]);
assertPostgresIsReady();
ensureBackendTestDatabase();
runCompose(['build', config.BACKEND_TEST_TOOLS_SERVICE]);
process.exit(runTests());
