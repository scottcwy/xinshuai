import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { basename, resolve } from 'node:path';

const NAMED_COMPOSE_VALUES = [
  'COMPOSE_PROJECT_NAME',
  'APP_IMAGE',
  'WORKER_IMAGE',
  'TOOLS_IMAGE',
  'OPS_IMAGE',
  'COMPOSE_PULL_POLICY',
];

function readEnvFile(filePath) {
  if (!filePath || !existsSync(filePath)) return {};

  const values = {};
  for (const line of readFileSync(filePath, 'utf8').split('\n')) {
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

function worktreeSlug(worktreeRoot) {
  const directory = basename(worktreeRoot)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 32);
  return directory || 'worktree';
}

export function getWorktreeIdentity(worktreeRoot = process.cwd()) {
  const absoluteRoot = resolve(worktreeRoot);
  const pathHash = createHash('sha256')
    .update(absoluteRoot)
    .digest('hex')
    .slice(0, 10);
  const projectName = `staraigc-${worktreeSlug(absoluteRoot)}-${pathHash}`;

  return { projectName };
}

export function getComposeEnvironment(
  worktreeRoot = process.cwd(),
  baseEnvironment = process.env,
  envFile
) {
  const identity = getWorktreeIdentity(worktreeRoot);
  const envFileValues = readEnvFile(envFile);
  const environment = { ...baseEnvironment };
  const configuredValue = (name) =>
    baseEnvironment[name] || envFileValues[name] || '';

  const defaults = {
    COMPOSE_PROJECT_NAME: identity.projectName,
    APP_IMAGE: `${identity.projectName}-app:prodlike`,
    WORKER_IMAGE: `${identity.projectName}-media-worker:prodlike`,
    TOOLS_IMAGE: `${identity.projectName}-tools:prodlike`,
    OPS_IMAGE: `${identity.projectName}-ops:prodlike`,
    COMPOSE_PULL_POLICY: 'never',
  };

  for (const name of NAMED_COMPOSE_VALUES) {
    if (!configuredValue(name)) environment[name] = defaults[name];
  }

  return environment;
}
