import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import {
  chmod,
  cp,
  mkdir,
  mkdtemp,
  readFile,
  writeFile,
} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

const root = path.resolve(import.meta.dirname, '../..');
const sha = 'd'.repeat(40);
const digest = 'sha256:' + 'e'.repeat(64);

async function executable(filePath, content) {
  await writeFile(filePath, content, { mode: 0o700 });
  await chmod(filePath, 0o700);
}

function productionEnv() {
  return [
    'TARGET_PLATFORM=linux/amd64',
    'COMPOSE_PULL_POLICY=always',
    'COMPOSE_PROJECT_NAME=staraigc-production',
    'DATABASE_URL=postgres://staraigc@postgres:5432/staraigc',
    'POSTGRES_DB=staraigc',
    'POSTGRES_USER=staraigc',
    'POSTGRES_PASSWORD=production-password',
    'AUTH_URL=https://app.invalid',
    'AUTH_SECRET=auth-secret',
    'VITE_APP_URL=https://app.invalid',
    'CONFIG_ENCRYPTION_KEY=config-encryption-key',
    'MEDIA_PLAYBACK_SECRET=playback-secret',
    'TURNSTILE_SITE_KEY=turnstile-site-key',
    'TURNSTILE_SECRET=turnstile-secret',
    'TURNSTILE_EXPECTED_HOSTNAME=app.invalid',
    'CADDY_SITE_ADDRESS=app.invalid',
    'CADDY_BIND_IP=0.0.0.0',
    'CADDY_HTTP_PORT=80',
    'CADDY_HTTPS_PORT=443',
    'MEDIA_TEMP_HOST_PATH=/opt/staraigc/tmp/media',
    'GHCR_IMAGE_PREFIX=ghcr.io/acme/staraigc',
    'GHCR_USERNAME=deploy-bot',
    'CVM_HEALTHCHECK_URL=https://app.invalid',
    'R2_PUBLIC_BUCKET=public',
    'R2_PUBLIC_ENDPOINT=https://r2.invalid/public',
    'R2_PUBLIC_DOMAIN=https://cdn.invalid',
    'R2_PUBLIC_ACCESS_KEY=public-key',
    'R2_PUBLIC_SECRET_KEY=public-secret',
    'R2_PRIVATE_BUCKET=private',
    'R2_PRIVATE_ENDPOINT=https://r2.invalid/private',
    'R2_PRIVATE_ACCESS_KEY=private-key',
    'R2_PRIVATE_SECRET_KEY=private-secret',
    'R2_BACKUP_BUCKET=backup',
    'R2_BACKUP_ENDPOINT=https://r2.invalid/backup',
    'R2_BACKUP_ACCESS_KEY=backup-key',
    'R2_BACKUP_SECRET_KEY=backup-secret',
    'BACKUP_BUCKET=backup',
    'BACKUP_R2_ENDPOINT=https://r2.invalid/backup',
    'BACKUP_R2_ACCESS_KEY_ID=backup-key',
    'BACKUP_R2_SECRET_ACCESS_KEY=backup-secret',
  ].join('\n');
}

function run(command, args, env) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, {
      env,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (chunk) => (stdout += chunk));
    child.stderr.on('data', (chunk) => (stderr += chunk));
    child.on('error', reject);
    child.on('close', (code) => resolve({ code, stdout, stderr }));
  });
}

test('CVM deploy consumes the release manifest and never resolves mutable tags', async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'staraigc-deploy-'));
  const bin = path.join(directory, 'bin');
  const releases = path.join(directory, 'releases');
  const fakeBin = path.join(directory, 'fake-bin');
  await mkdir(bin, { recursive: true });
  await mkdir(releases, { recursive: true });
  await mkdir(fakeBin, { recursive: true });

  await cp(
    path.join(root, 'deploy/cvm/deploy.sh'),
    path.join(bin, 'deploy.sh')
  );
  await cp(
    path.join(root, 'scripts/validate-release-manifest.mjs'),
    path.join(bin, 'validate-release-manifest.mjs')
  );
  await executable(path.join(bin, 'require-x86_64.sh'), '#!/bin/sh\nexit 0\n');
  await executable(
    path.join(bin, 'validate-production-env.mjs'),
    '#!/usr/bin/env node\nprocess.exit(0)\n'
  );
  await executable(
    path.join(bin, 'health.sh'),
    '#!/bin/sh\ncurl --fail "$CVM_HEALTHCHECK_URL/health/live"\ncurl --fail "$CVM_HEALTHCHECK_URL/health/ready"\n'
  );

  const dockerLog = path.join(directory, 'docker.log');
  await executable(
    path.join(fakeBin, 'docker'),
    `#!/bin/sh\nprintf '%s\\n' "$*" >> "${dockerLog}"\nexit 0\n`
  );
  await executable(path.join(fakeBin, 'curl'), '#!/bin/sh\nexit 0\n');
  const compose = path.join(bin, 'compose-stub');
  await executable(compose, '#!/bin/sh\nexit 0\n');

  const manifest = {
    schemaVersion: 1,
    gitSha: sha,
    platform: 'linux/amd64',
    images: Object.fromEntries(
      ['app', 'worker', 'tools', 'ops'].map((name) => {
        const repository = `ghcr.io/acme/staraigc-${name}`;
        return [name, { repository, digest, ref: `${repository}@${digest}` }];
      })
    ),
  };
  await writeFile(
    path.join(releases, `${sha}.json`),
    `${JSON.stringify(manifest)}\n`
  );
  await writeFile(path.join(directory, '.env.production'), productionEnv(), {
    mode: 0o600,
  });

  const result = await run(path.join(bin, 'deploy.sh'), [sha], {
    ...process.env,
    PATH: `${fakeBin}:${process.env.PATH}`,
    STARAIGC_ROOT: directory,
    STARAIGC_COMPOSE_COMMAND: compose,
    STARAIGC_NODE_RUNNER: process.execPath,
  });

  assert.equal(result.code, 0, `${result.stdout}\n${result.stderr}`);
  const dockerLogText = await readFile(dockerLog, 'utf8');
  assert.equal(
    (dockerLogText.match(/ghcr\.io\/acme\/staraigc-/g) || []).length,
    4
  );
  assert.doesNotMatch(dockerLogText, /:sha-|:main/);
  const release = await readFile(path.join(releases, `${sha}.env`), 'utf8');
  assert.match(
    release,
    new RegExp(`APP_IMAGE=ghcr\\.io/acme/staraigc-app@${digest}`)
  );
  assert.equal(
    await readFile(path.join(directory, 'release.env'), 'utf8'),
    release
  );
});
