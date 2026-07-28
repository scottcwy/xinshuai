import { readFile } from 'node:fs/promises';

export const IMAGE_NAMES = [
  'APP_IMAGE',
  'WORKER_IMAGE',
  'TOOLS_IMAGE',
  'OPS_IMAGE',
];
const REQUIRED_NAMES = [
  'COMPOSE_PROJECT_NAME',
  'DATABASE_URL',
  'POSTGRES_DB',
  'POSTGRES_USER',
  'POSTGRES_PASSWORD',
  'AUTH_URL',
  'AUTH_SECRET',
  'VITE_APP_URL',
  'CONFIG_ENCRYPTION_KEY',
  'MEDIA_PLAYBACK_SECRET',
  'TURNSTILE_SITE_KEY',
  'TURNSTILE_SECRET',
  'TURNSTILE_EXPECTED_HOSTNAME',
  'CADDY_SITE_ADDRESS',
  'CADDY_BIND_IP',
  'CADDY_HTTP_PORT',
  'CADDY_HTTPS_PORT',
  'MEDIA_TEMP_HOST_PATH',
  'GHCR_IMAGE_PREFIX',
  'GHCR_USERNAME',
  'CVM_HEALTHCHECK_URL',
  'R2_PUBLIC_BUCKET',
  'R2_PUBLIC_ENDPOINT',
  'R2_PUBLIC_DOMAIN',
  'R2_PUBLIC_ACCESS_KEY',
  'R2_PUBLIC_SECRET_KEY',
  'R2_PRIVATE_BUCKET',
  'R2_PRIVATE_ENDPOINT',
  'R2_PRIVATE_ACCESS_KEY',
  'R2_PRIVATE_SECRET_KEY',
  'R2_BACKUP_BUCKET',
  'R2_BACKUP_ENDPOINT',
  'R2_BACKUP_ACCESS_KEY',
  'R2_BACKUP_SECRET_KEY',
  'BACKUP_BUCKET',
  'BACKUP_R2_ENDPOINT',
  'BACKUP_R2_ACCESS_KEY_ID',
  'BACKUP_R2_SECRET_ACCESS_KEY',
];

const PLACEHOLDER_PATTERN =
  /(?:change[-_ ]before[-_ ]deploy|local[-_ ]prodlike|replace[-_ ](?:me|with)|example\.com|owner\/repository|account_id)/i;
const DIGEST_PATTERN = /^[\w./-]+@sha256:[0-9a-f]{64}$/;

function unquote(value) {
  if (value.length < 2) return value;
  const first = value[0];
  const last = value.at(-1);
  if (first === "'" && last === "'") return value.slice(1, -1);
  if (first !== '"' || last !== '"') return value;
  return value
    .slice(1, -1)
    .replaceAll('\\n', '\n')
    .replaceAll('\\r', '\r')
    .replaceAll('\\"', '"')
    .replaceAll('\\\\', '\\');
}

export function parseEnvText(text) {
  const values = {};
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const separator = line.indexOf('=');
    if (separator <= 0)
      throw new Error('environment file contains an invalid line');
    const name = line.slice(0, separator).trim();
    if (!/^[A-Z][A-Z0-9_]*$/.test(name)) {
      throw new Error(`invalid environment name: ${name}`);
    }
    values[name] = unquote(line.slice(separator + 1).trim());
  }
  return values;
}

function required(values, name) {
  const value = values[name]?.trim();
  if (!value) throw new Error(`${name} is required`);
  return value;
}

export function isPlaceholder(value) {
  return PLACEHOLDER_PATTERN.test(value || '');
}

function assertNoPlaceholder(values, name) {
  if (isPlaceholder(values[name])) {
    throw new Error(`${name} still contains a placeholder value`);
  }
}

export function validateProductionEnvironment(values, options = {}) {
  for (const name of REQUIRED_NAMES) {
    required(values, name);
    assertNoPlaceholder(values, name);
  }

  if (values.TARGET_PLATFORM !== 'linux/amd64') {
    throw new Error('TARGET_PLATFORM must be linux/amd64');
  }
  if (values.COMPOSE_PULL_POLICY !== 'always') {
    throw new Error('COMPOSE_PULL_POLICY must be always in production');
  }
  if (!/^staraigc-[a-z0-9-]+$/.test(values.COMPOSE_PROJECT_NAME)) {
    throw new Error('COMPOSE_PROJECT_NAME must use the staraigc-* namespace');
  }
  const imagePrefix = required(values, 'GHCR_IMAGE_PREFIX');
  if (!/^ghcr\.io\/[a-z0-9_.-]+\/[a-z0-9_.-]+$/i.test(imagePrefix)) {
    throw new Error('GHCR_IMAGE_PREFIX must point to a GHCR repository prefix');
  }
  if (!options.skipImageRefs) {
    for (const name of IMAGE_NAMES) {
      const imageRef = required(values, name);
      if (!DIGEST_PATTERN.test(imageRef)) {
        throw new Error(`${name} must be pinned to a full OCI digest`);
      }
      const suffix = name.slice(0, -'_IMAGE'.length).toLowerCase();
      if (!imageRef.startsWith(`${imagePrefix}-${suffix}@`)) {
        throw new Error(`${name} must use the GHCR_IMAGE_PREFIX repository`);
      }
    }
  }
  if (!/^https:\/\//i.test(required(values, 'CVM_HEALTHCHECK_URL'))) {
    throw new Error('CVM_HEALTHCHECK_URL must use HTTPS');
  }
  if (
    /^(?:https?:\/\/)?(?:localhost|127\.0\.0\.1|0\.0\.0\.0)/i.test(
      values.VITE_APP_URL
    )
  ) {
    throw new Error('VITE_APP_URL cannot point to localhost in production');
  }
  if (values.CADDY_SITE_ADDRESS.startsWith(':')) {
    throw new Error('CADDY_SITE_ADDRESS must name the production host');
  }
  if (required(values, 'CADDY_BIND_IP') !== '0.0.0.0') {
    throw new Error('CADDY_BIND_IP must be 0.0.0.0 in production');
  }
  if (required(values, 'CADDY_HTTP_PORT') !== '80') {
    throw new Error('CADDY_HTTP_PORT must be 80 in production');
  }
  if (required(values, 'CADDY_HTTPS_PORT') !== '443') {
    throw new Error('CADDY_HTTPS_PORT must be 443 in production');
  }
  if (!/^https:\/\//i.test(required(values, 'R2_PUBLIC_DOMAIN'))) {
    throw new Error('R2_PUBLIC_DOMAIN must use HTTPS');
  }
  if (values.POSTGRES_HOST_AUTH_METHOD?.toLowerCase() === 'trust') {
    throw new Error(
      'POSTGRES_HOST_AUTH_METHOD=trust is not allowed in production'
    );
  }
  if (!values.MEDIA_TEMP_HOST_PATH.startsWith('/')) {
    throw new Error('MEDIA_TEMP_HOST_PATH must be an absolute host path');
  }
  if (!options.skipHostArch && process.arch !== 'x64') {
    throw new Error(
      `production host architecture must be x86_64, got ${process.arch}`
    );
  }
  return {
    platform: 'linux/amd64',
    imageCount: options.skipImageRefs ? 0 : IMAGE_NAMES.length,
    imagePrefix,
  };
}

export async function validateProductionEnvFile(filePath, options = {}) {
  const values = parseEnvText(await readFile(filePath, 'utf8'));
  if (options.releaseFile) {
    Object.assign(
      values,
      parseEnvText(await readFile(options.releaseFile, 'utf8'))
    );
  }
  return validateProductionEnvironment(values, options);
}

if (process.argv[1]?.endsWith('/validate-production-env.mjs')) {
  const filePath = process.argv[2] || process.env.PRODUCTION_ENV_FILE;
  if (!filePath) {
    console.error(
      'usage: node scripts/validate-production-env.mjs /path/to/.env.production'
    );
    process.exitCode = 2;
  } else {
    validateProductionEnvFile(filePath, {
      releaseFile: process.argv[3] || process.env.RELEASE_ENV_FILE,
    })
      .then((result) => {
        console.log(
          `production environment valid: ${result.platform}, ${result.imageCount} pinned images`
        );
      })
      .catch((error) => {
        console.error(
          error instanceof Error
            ? error.message
            : 'production environment invalid'
        );
        process.exitCode = 1;
      });
  }
}
