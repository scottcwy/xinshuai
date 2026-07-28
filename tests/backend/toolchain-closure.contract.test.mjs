import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { chmod, mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

import { buildReleaseManifest } from '../../scripts/build-release-manifest.mjs';
import { buildS3ApiArgs } from '../../scripts/r2-cli.mjs';
import { parseChecksumSidecar } from '../../scripts/restore-rehearsal.mjs';
import {
  parseEnvText,
  validateProductionEnvironment,
} from '../../scripts/validate-production-env.mjs';
import { validateReleaseManifest } from '../../scripts/validate-release-manifest.mjs';

const digest = (character) => `sha256:${character.repeat(64)}`;

const root = path.resolve(import.meta.dirname, '../..');

async function executable(filePath, content) {
  await writeFile(filePath, content, { mode: 0o700 });
  await chmod(filePath, 0o700);
}

function run(command, args, env) {
  return new Promise((resolve) => {
    const child = spawn(command, args, {
      env,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (chunk) => (stdout += chunk));
    child.stderr.on('data', (chunk) => (stderr += chunk));
    child.on('error', (error) =>
      resolve({ code: null, error, stdout, stderr })
    );
    child.on('close', (code) => resolve({ code, stdout, stderr }));
  });
}

function productionValues() {
  const values = {
    TARGET_PLATFORM: 'linux/amd64',
    COMPOSE_PULL_POLICY: 'always',
    COMPOSE_PROJECT_NAME: 'staraigc-production',
    DATABASE_URL: 'postgres://staraigc@postgres:5432/staraigc',
    POSTGRES_DB: 'staraigc',
    POSTGRES_USER: 'staraigc',
    POSTGRES_PASSWORD: 'database-password',
    AUTH_URL: 'https://app.staraigc.cn',
    AUTH_SECRET: 'auth-secret',
    VITE_APP_URL: 'https://app.staraigc.cn',
    CONFIG_ENCRYPTION_KEY: 'config-encryption-key',
    MEDIA_PLAYBACK_SECRET: 'playback-secret',
    TURNSTILE_SITE_KEY: 'site-key',
    TURNSTILE_SECRET: 'turnstile-secret',
    TURNSTILE_EXPECTED_HOSTNAME: 'app.staraigc.cn',
    CADDY_SITE_ADDRESS: 'app.staraigc.cn',
    MEDIA_TEMP_HOST_PATH: '/opt/staraigc/tmp/media',
    GHCR_IMAGE_PREFIX: 'ghcr.io/example/staraigc',
    CVM_HEALTHCHECK_URL: 'https://app.staraigc.cn',
    R2_PUBLIC_BUCKET: 'public-assets',
    R2_PUBLIC_ENDPOINT: 'https://r2.example/public',
    R2_PUBLIC_ACCESS_KEY: 'public-key',
    R2_PUBLIC_SECRET_KEY: 'public-secret',
    R2_PRIVATE_BUCKET: 'private-business',
    R2_PRIVATE_ENDPOINT: 'https://r2.example/private',
    R2_PRIVATE_ACCESS_KEY: 'private-key',
    R2_PRIVATE_SECRET_KEY: 'private-secret',
    R2_BACKUP_BUCKET: 'backup',
    R2_BACKUP_ENDPOINT: 'https://r2.example/backup',
    R2_BACKUP_ACCESS_KEY: 'backup-key',
    R2_BACKUP_SECRET_KEY: 'backup-secret',
    BACKUP_BUCKET: 'backup',
    BACKUP_R2_ENDPOINT: 'https://r2.example/backup',
    BACKUP_R2_ACCESS_KEY_ID: 'backup-key',
    BACKUP_R2_SECRET_ACCESS_KEY: 'backup-secret',
  };
  for (const name of [
    'APP_IMAGE',
    'WORKER_IMAGE',
    'TOOLS_IMAGE',
    'OPS_IMAGE',
  ]) {
    const suffix = name.slice(0, -'_IMAGE'.length).toLowerCase();
    values[name] = `ghcr.io/example/staraigc-${suffix}@${digest('a')}`;
  }
  return values;
}

test('production env validation requires amd64 and digest-pinned images', () => {
  const values = productionValues();
  assert.deepEqual(
    validateProductionEnvironment(values, { skipHostArch: true }),
    {
      platform: 'linux/amd64',
      imageCount: 4,
      imagePrefix: 'ghcr.io/example/staraigc',
    }
  );
  assert.throws(
    () =>
      validateProductionEnvironment(
        { ...values, TARGET_PLATFORM: 'linux/arm64' },
        { skipHostArch: true }
      ),
    /linux\/amd64/
  );
  assert.throws(
    () =>
      validateProductionEnvironment(
        { ...values, APP_IMAGE: 'ghcr.io/example/app:main' },
        { skipHostArch: true }
      ),
    /full OCI digest/
  );
  assert.throws(
    () =>
      validateProductionEnvironment(
        {
          ...values,
          APP_IMAGE: `ghcr.io/other/staraigc-app@${digest('a')}`,
        },
        { skipHostArch: true }
      ),
    /GHCR_IMAGE_PREFIX/
  );
  assert.equal(parseEnvText('A="value with spaces"\nB=plain').B, 'plain');
});

test('SSR production config prefers runtime VITE_APP_URL over build defaults', async () => {
  const config = await readFile('src/config/index.ts', 'utf8');
  assert.match(
    config,
    /typeof window === 'undefined'[\s\S]*procEnv\[key\] \?\? metaEnv\[key\][\s\S]*metaEnv\[key\] \?\? procEnv\[key\]/
  );
});

test('production readiness uses the pinned CI Node toolchain', async () => {
  const workflow = await readFile(
    '.github/workflows/production-readiness.yml',
    'utf8'
  );
  assert.match(workflow, /NODE_VERSION: 22\.22\.0/);
  assert.match(workflow, /PNPM_VERSION: 10\.30\.0/);
  assert.match(workflow, /pnpm\/action-setup@/);
  assert.match(workflow, /actions\/setup-node@/);
  assert.doesNotMatch(workflow, /corepack prepare/);
});

test('release manifest records four immutable image references', async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'staraigc-release-'));
  const output = path.join(directory, 'release.json');
  for (const name of ['app', 'worker', 'tools', 'ops']) {
    await writeFile(
      path.join(directory, `${name}.digest`),
      `${digest(name === 'ops' ? 'd' : 'a')}\n`
    );
  }
  const manifest = await buildReleaseManifest({
    gitSha: 'a'.repeat(40),
    imagePrefix: 'ghcr.io/example/staraigc',
    inputDir: directory,
    output,
  });
  assert.equal(manifest.platform, 'linux/amd64');
  assert.deepEqual(Object.keys(manifest.images), [
    'app',
    'worker',
    'tools',
    'ops',
  ]);
  assert.match(await readFile(output, 'utf8'), /"schemaVersion": 1/);
});

test('release manifest validation emits digest-only deployment variables', async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'staraigc-manifest-'));
  const output = path.join(directory, 'release.env');
  const manifest = {
    schemaVersion: 1,
    gitSha: 'b'.repeat(40),
    platform: 'linux/amd64',
    images: Object.fromEntries(
      ['app', 'worker', 'tools', 'ops'].map((name) => {
        const repository = `ghcr.io/example/staraigc-${name}`;
        const ref = `${repository}@${digest('c')}`;
        return [name, { repository, digest: digest('c'), ref }];
      })
    ),
  };
  await writeFile(
    path.join(directory, 'release.json'),
    JSON.stringify(manifest)
  );

  const result = await validateReleaseManifest({
    filePath: path.join(directory, 'release.json'),
    expectedSha: manifest.gitSha,
    expectedImagePrefix: 'ghcr.io/example/staraigc',
    output,
  });
  assert.match(result, /APP_IMAGE=ghcr\.io\/example\/staraigc-app@sha256:/);
  assert.match(result, /OPS_IMAGE=ghcr\.io\/example\/staraigc-ops@sha256:/);
  assert.doesNotMatch(result, /:main|:sha-/);
});

test('S3 API requests do not pass high-level-only options', () => {
  assert.deepEqual(
    buildS3ApiArgs('head-object', {
      bucket: 'backup',
      key: 'postgres/latest.dump',
      endpoint: 'https://r2.example',
    }),
    [
      's3api',
      'head-object',
      '--bucket',
      'backup',
      '--key',
      'postgres/latest.dump',
      '--endpoint-url',
      'https://r2.example',
    ]
  );
  assert.deepEqual(
    buildS3ApiArgs('list-objects-v2', {
      bucket: 'backup',
      prefix: 'postgres/',
      endpoint: 'https://r2.example',
      continuationToken: 'next-page',
    }),
    [
      's3api',
      'list-objects-v2',
      '--bucket',
      'backup',
      '--prefix',
      'postgres/',
      '--endpoint-url',
      'https://r2.example',
      '--output',
      'json',
      '--continuation-token',
      'next-page',
    ]
  );
});

test('restore checksum sidecar parser rejects mismatched or malformed data', () => {
  assert.equal(
    parseChecksumSidecar(
      `${'a'.repeat(64)}  postgres-2026-07-29.dump\n`,
      'postgres-2026-07-29.dump'
    ),
    'a'.repeat(64)
  );
  assert.throws(
    () =>
      parseChecksumSidecar(
        `${'b'.repeat(64)}  other.dump\n`,
        'postgres-2026-07-29.dump'
      ),
    /does not match/
  );
});

test('CVM node runner delegates to the installed Node binary', async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'staraigc-node-'));
  const nodeArgs = path.join(directory, 'node-args');
  const fakeNode = path.join(directory, 'fake-node');
  await executable(
    fakeNode,
    '#!/bin/sh\nprintf \'%s\\n\' "$*" > "$NODE_ARGS_FILE"\n'
  );

  const result = await run(
    path.join(root, 'deploy/cvm/node-run.sh'),
    ['-e', 'process.exit(0)'],
    {
      ...process.env,
      NODE_BIN: fakeNode,
      NODE_ARGS_FILE: nodeArgs,
    }
  );

  assert.equal(result.code, 0, `${result.stdout}\n${result.stderr}`);
  assert.equal(await readFile(nodeArgs, 'utf8'), '-e process.exit(0)\n');
});

test('config refresh returns failure when the changed config cannot restart the service', async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'staraigc-refresh-'));
  const fakeBin = path.join(directory, 'fake-bin');
  const envFile = path.join(directory, '.env.production');
  const puller = path.join(directory, 'puller');
  const fakeNode = path.join(directory, 'fake-node');
  const systemctlLog = path.join(directory, 'systemctl.log');
  await mkdir(fakeBin);
  await writeFile(envFile, 'VALUE=before\n');
  await executable(
    puller,
    `#!/bin/sh\nprintf 'VALUE=after\\n' > "${envFile}"\n`
  );
  await executable(fakeNode, '#!/bin/sh\nexec "$@"\n');
  await executable(
    path.join(fakeBin, 'systemctl'),
    `#!/bin/sh\nprintf '%s\\n' "$*" > "${systemctlLog}"\nexit 17\n`
  );

  const result = await run(
    path.join(root, 'deploy/cvm/refresh-config.sh'),
    [],
    {
      ...process.env,
      PATH: `${fakeBin}:${process.env.PATH}`,
      STARAIGC_ENV_FILE: envFile,
      STARAIGC_CONFIG_PULLER: puller,
      STARAIGC_NODE_RUNNER: fakeNode,
    }
  );

  assert.notEqual(result.code, 0, `${result.stdout}\n${result.stderr}`);
  assert.equal(
    await readFile(systemctlLog, 'utf8'),
    'try-restart staraigc.service\n'
  );
});

test('production toolchain keeps deployment wiring and freshness gates explicit', async () => {
  const [
    compose,
    smoke,
    deploy,
    install,
    restore,
    rollback,
    nodeRunner,
    configUnit,
  ] = await Promise.all([
    readFile('compose.prodlike.yml', 'utf8'),
    readFile('scripts/prodlike-smoke.mjs', 'utf8'),
    readFile('deploy/cvm/deploy.sh', 'utf8'),
    readFile('deploy/cvm/install.sh', 'utf8'),
    readFile('scripts/restore-check.mjs', 'utf8'),
    readFile('deploy/cvm/rollback.sh', 'utf8'),
    readFile('deploy/cvm/node-run.sh', 'utf8'),
    readFile('deploy/systemd/staraigc-config.service', 'utf8'),
  ]);

  assert.match(compose, /TURNSTILE_SECRET/);
  assert.match(compose, /CLAMAV_DB_MAX_AGE_MINUTES/);
  assert.match(compose, /find .*clamav/);
  assert.doesNotMatch(
    smoke,
    /build', 'app', 'media-worker', 'migrate', 'backup', 'capacity'/
  );
  assert.match(smoke, /OPS_LOCAL_OPS_SMOKE/);
  assert.match(deploy, /validate-release-manifest\.mjs/);
  assert.doesNotMatch(deploy, /:sha-\$release_sha/);
  assert.match(install, /tmp\/media/);
  assert.match(install, /node\.path/);
  assert.match(install, /process\.versions\.node/);
  assert.match(nodeRunner, /node\.path/);
  assert.match(configUnit, /node-run\.sh/);
  assert.match(rollback, /RELEASE_SHA/);
  assert.match(restore, /--clean/);
  assert.match(restore, /ANALYZE/);
  assert.match(restore, /keyTableStats/);

  const rehearsal = await readFile('deploy/cvm/restore-rehearsal.sh', 'utf8');
  assert.match(rehearsal, /restore_postgres_data/);
  assert.match(rehearsal, /docker volume rm/);
});
