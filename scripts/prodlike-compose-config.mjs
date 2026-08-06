import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { validateProductionCosDirectUploadConfig } from '../src/config/cos-direct-upload.mjs';

export const DEFAULT_COMPOSE_FILE = 'compose.prodlike.yml';
export const DEFAULT_ENV_FILE = 'deploy/compose.env.example';

const REQUIRED_ENV_KEYS = [
  'STARAIGC_ENV',
  'DOCKER_CONTEXT',
  'COMPOSE_PROJECT_NAME',
  'APP_IMAGE',
  'WORKER_IMAGE',
  'TOOLS_IMAGE',
  'COMPOSE_PULL_POLICY',
  'TARGET_PLATFORM',
  'NODE_IMAGE',
  'PNPM_VERSION',
  'PNPM_REGISTRY',
  'DATABASE_PROVIDER',
  'POSTGRES_DB',
  'POSTGRES_USER',
  'POSTGRES_PASSWORD',
  'DATABASE_URL',
  'DB_MAX_CONNECTIONS',
  'AUTH_URL',
  'AUTH_SECRET',
  'BUILD_REVISION',
  'VITE_APP_URL',
  'CONFIG_ENCRYPTION_KEY',
  'MEDIA_PLAYBACK_SECRET',
  'ASSIGNMENT_VIDEO_UPLOAD_PROVIDER',
  'CADDY_SITE_ADDRESS',
  'CADDY_BIND_IP',
  'CADDY_HTTP_PORT',
  'CADDY_HTTPS_PORT',
  'MEDIA_TEMP_HOST_PATH',
  'OPS_BASE_URL',
];

const OPTIONAL_ENV_KEYS = [
  'R2_PUBLIC_BUCKET',
  'R2_PUBLIC_ENDPOINT',
  'R2_PUBLIC_DOMAIN',
  'R2_PUBLIC_ACCESS_KEY',
  'R2_PUBLIC_SECRET_KEY',
  'R2_PUBLIC_REGION',
  'R2_PRIVATE_BUCKET',
  'R2_PRIVATE_ENDPOINT',
  'R2_PRIVATE_ACCESS_KEY',
  'R2_PRIVATE_SECRET_KEY',
  'R2_PRIVATE_REGION',
  'R2_BACKUP_BUCKET',
  'R2_BACKUP_ENDPOINT',
  'R2_BACKUP_ACCESS_KEY',
  'R2_BACKUP_SECRET_KEY',
  'R2_BACKUP_REGION',
  'COS_BUCKET',
  'COS_REGION',
  'COS_SECRET_ID',
  'COS_SECRET_KEY',
  'COS_STS_ENDPOINT',
];

const ENV_FILE_KEYS = [...REQUIRED_ENV_KEYS, ...OPTIONAL_ENV_KEYS];

// These values must come from the selected env file. Passing them through from
// a shell is exactly how a host development database or another Docker daemon
// silently wins over the intended Compose target.
const AMBIENT_CONFIG_KEYS = [...ENV_FILE_KEYS, 'DOCKER_HOST'];

const PROCESS_ENV_KEYS = [
  'PATH',
  'HOME',
  'TMPDIR',
  'LANG',
  'LC_ALL',
  'TERM',
  'NO_COLOR',
  'PNPM_HOME',
  'XDG_CONFIG_HOME',
  'XDG_CACHE_HOME',
];

export function readEnvFile(filePath) {
  if (!filePath || !existsSync(resolve(filePath))) {
    throw new Error(
      `Compose env file does not exist: ${filePath || '<empty>'}`
    );
  }

  const values = {};
  for (const line of readFileSync(resolve(filePath), 'utf8').split('\n')) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;

    const separator = trimmed.indexOf('=');
    if (separator <= 0) continue;

    const key = trimmed.slice(0, separator).trim();
    let value = trimmed.slice(separator + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    values[key] = value;
  }
  return values;
}

function requireEnvValue(environment, key) {
  if (!environment[key]?.trim()) {
    throw new Error(`Compose env file requires ${key}`);
  }
}

function requireEnvKey(environment, key) {
  if (!Object.prototype.hasOwnProperty.call(environment, key)) {
    throw new Error(`Compose env file requires an entry for ${key}`);
  }
}

export function validateComposeEnvironment(environment) {
  for (const key of REQUIRED_ENV_KEYS) requireEnvValue(environment, key);
  for (const key of OPTIONAL_ENV_KEYS) requireEnvKey(environment, key);

  if (!['local-prodlike', 'production'].includes(environment.STARAIGC_ENV)) {
    throw new Error(
      `Unsupported STARAIGC_ENV=${environment.STARAIGC_ENV}; expected local-prodlike or production`
    );
  }

  if (!/^[a-z0-9][a-z0-9_-]{0,62}$/.test(environment.COMPOSE_PROJECT_NAME)) {
    throw new Error(
      `Invalid COMPOSE_PROJECT_NAME=${environment.COMPOSE_PROJECT_NAME}`
    );
  }

  if (environment.DATABASE_PROVIDER !== 'postgres') {
    throw new Error(
      `Compose deployment requires DATABASE_PROVIDER=postgres, got ${environment.DATABASE_PROVIDER}`
    );
  }

  let databaseUrl;
  try {
    databaseUrl = new URL(environment.DATABASE_URL);
  } catch {
    throw new Error('DATABASE_URL must be a valid PostgreSQL URL');
  }

  if (
    !['postgres:', 'postgresql:'].includes(databaseUrl.protocol) ||
    databaseUrl.hostname !== 'postgres'
  ) {
    throw new Error(
      `DATABASE_URL must point to the Compose postgres service, got ${databaseUrl.hostname || '<missing>'}`
    );
  }

  if (databaseUrl.port !== '5432') {
    throw new Error(
      `DATABASE_URL must use the Compose PostgreSQL port 5432, got ${databaseUrl.port || '<default>'}`
    );
  }

  const databaseUser = decodeURIComponent(databaseUrl.username);
  if (databaseUser !== environment.POSTGRES_USER) {
    throw new Error(
      `DATABASE_URL user must match POSTGRES_USER ${environment.POSTGRES_USER}`
    );
  }

  const databasePassword = decodeURIComponent(databaseUrl.password);
  if (databasePassword !== environment.POSTGRES_PASSWORD) {
    throw new Error('DATABASE_URL password must match POSTGRES_PASSWORD');
  }

  const databaseName = decodeURIComponent(
    databaseUrl.pathname.replace(/^\//, '')
  );
  if (databaseName !== environment.POSTGRES_DB) {
    throw new Error(
      `DATABASE_URL database ${databaseName || '<missing>'} must match POSTGRES_DB ${environment.POSTGRES_DB}`
    );
  }

  if (environment.DOCKER_HOST) {
    throw new Error('DOCKER_HOST must not be supplied in a Compose env file');
  }

  if (environment.STARAIGC_ENV === 'production') {
    validateProductionEnvironment(environment);
  }
}

export function validateProductionEnvironment(environment) {
  if (environment.STARAIGC_ENV !== 'production') {
    throw new Error(
      `Production validation requires STARAIGC_ENV=production, got ${environment.STARAIGC_ENV || '<missing>'}`
    );
  }
  validateProductionCosDirectUploadConfig(environment);
}

export function assertLocalComposeEnvironment(environment) {
  if (environment.STARAIGC_ENV !== 'local-prodlike') {
    throw new Error(
      `Local Compose commands require STARAIGC_ENV=local-prodlike, got ${environment.STARAIGC_ENV}`
    );
  }

  if (environment.COMPOSE_PROJECT_NAME !== 'staraigc-prodlike') {
    throw new Error(
      `Local Compose commands require COMPOSE_PROJECT_NAME=staraigc-prodlike, got ${environment.COMPOSE_PROJECT_NAME}`
    );
  }
}

export function getDockerInfoCommand(environment) {
  return ['--context', environment.DOCKER_CONTEXT, 'info'];
}

export function getCanonicalWorktreeRoot(worktreeRoot = process.cwd()) {
  let worktreeList;
  try {
    worktreeList = execFileSync('git', ['worktree', 'list', '--porcelain'], {
      cwd: resolve(worktreeRoot),
      encoding: 'utf8',
    });
  } catch (error) {
    throw new Error(
      `Unable to determine the canonical Git worktree: ${error.message}`
    );
  }

  const canonicalLine = worktreeList
    .split(/\r?\n/)
    .find((line) => line.startsWith('worktree '));
  if (!canonicalLine) {
    throw new Error('Unable to determine the canonical Git worktree');
  }

  return resolve(canonicalLine.slice('worktree '.length).trim());
}

export function assertCanonicalLocalWorktree(
  worktreeRoot = process.cwd(),
  canonicalRoot = getCanonicalWorktreeRoot(worktreeRoot)
) {
  const currentRoot = resolve(worktreeRoot);
  const expectedRoot = resolve(canonicalRoot);
  if (currentRoot !== expectedRoot) {
    throw new Error(
      `Local Docker commands must run from the canonical worktree ${expectedRoot}; current worktree is ${currentRoot}`
    );
  }
}

function assertNoAmbientOverrides(environment, ambientEnvironment) {
  const conflicts = AMBIENT_CONFIG_KEYS.filter((key) =>
    Object.prototype.hasOwnProperty.call(ambientEnvironment, key)
  );

  if (conflicts.length > 0) {
    throw new Error(
      `Unset ambient environment variable ${conflicts.join(', ')}; Compose values must come only from the explicit env file`
    );
  }
}

export function getComposeEnvironment(
  envFile = DEFAULT_ENV_FILE,
  ambientEnvironment = process.env
) {
  const environment = readEnvFile(envFile);
  validateComposeEnvironment(environment);
  assertNoAmbientOverrides(environment, ambientEnvironment);
  return environment;
}

export function getComposeCommand(
  envFile = DEFAULT_ENV_FILE,
  environment = getComposeEnvironment(envFile)
) {
  return [
    '--context',
    environment.DOCKER_CONTEXT,
    'compose',
    '--project-name',
    environment.COMPOSE_PROJECT_NAME,
    '--env-file',
    envFile,
    '-f',
    DEFAULT_COMPOSE_FILE,
    '--profile',
    'tools',
  ];
}

export function getCommandEnvironment(
  explicitEnvironment = {},
  overrides = {},
  ambientEnvironment = process.env
) {
  const inherited = Object.fromEntries(
    PROCESS_ENV_KEYS.filter((key) =>
      Object.prototype.hasOwnProperty.call(ambientEnvironment, key)
    ).map((key) => [key, ambientEnvironment[key]])
  );

  return { ...inherited, ...explicitEnvironment, ...overrides };
}
