import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  chmod,
  mkdir,
  mkdtemp,
  readFile,
  stat,
  writeFile,
} from 'node:fs/promises';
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
    CADDY_BIND_IP: '0.0.0.0',
    CADDY_HTTP_PORT: '80',
    CADDY_HTTPS_PORT: '443',
    MEDIA_TEMP_HOST_PATH: '/opt/staraigc/tmp/media',
    GHCR_IMAGE_PREFIX: 'ghcr.io/example/staraigc',
    GHCR_USERNAME: 'deploy-bot',
    CVM_HEALTHCHECK_URL: 'https://app.staraigc.cn',
    R2_PUBLIC_BUCKET: 'public-assets',
    R2_PUBLIC_ENDPOINT: 'https://r2.example/public',
    R2_PUBLIC_DOMAIN: 'https://cdn.example',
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
  for (const [name, value] of [
    ['AUTH_SECRET', 'replace-with-a-real-secret'],
    ['GHCR_IMAGE_PREFIX', 'ghcr.io/OWNER/REPOSITORY'],
    ['R2_PUBLIC_ENDPOINT', 'https://ACCOUNT_ID.r2.cloudflarestorage.com'],
  ]) {
    assert.throws(
      () =>
        validateProductionEnvironment(
          { ...values, [name]: value },
          { skipHostArch: true }
        ),
      /placeholder/
    );
  }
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

test('GHCR publishing verifies all four immutable image digests', async () => {
  const workflow = await readFile(
    '.github/workflows/backend-quality.yml',
    'utf8'
  );
  assert.match(workflow, /release-verify:/);
  assert.match(workflow, /packages: read/);
  assert.match(workflow, /docker pull --platform linux\/amd64/);
  assert.match(workflow, /docker image inspect --format/);
  assert.match(workflow, /test [^\n]* = 4/);
});

test('CVM Secret examples cover the merged production contract', async () => {
  const [runtime, ops] = await Promise.all([
    readFile('deploy/cvm/runtime-secret.env.example', 'utf8'),
    readFile('deploy/cvm/ops-secret.env.example', 'utf8'),
  ]);
  const runtimeValues = parseEnvText(runtime);
  const opsValues = parseEnvText(ops);

  for (const name of [
    'TARGET_PLATFORM',
    'COMPOSE_PROJECT_NAME',
    'COMPOSE_PULL_POLICY',
    'DATABASE_URL',
    'POSTGRES_DB',
    'POSTGRES_USER',
    'POSTGRES_PASSWORD',
    'AUTH_URL',
    'AUTH_SECRET',
    'VITE_APP_URL',
    'CONFIG_ENCRYPTION_KEY',
    'MEDIA_PLAYBACK_SECRET',
    'CADDY_SITE_ADDRESS',
    'CADDY_BIND_IP',
    'CADDY_HTTP_PORT',
    'CADDY_HTTPS_PORT',
    'MEDIA_TEMP_HOST_PATH',
    'GHCR_IMAGE_PREFIX',
    'CVM_HEALTHCHECK_URL',
    'R2_PUBLIC_BUCKET',
    'R2_PRIVATE_BUCKET',
  ]) {
    assert.ok(
      runtimeValues[name],
      `${name} missing from runtime Secret example`
    );
  }
  for (const name of [
    'GHCR_USERNAME',
    'GHCR_TOKEN',
    'R2_BACKUP_BUCKET',
    'R2_BACKUP_ENDPOINT',
    'R2_BACKUP_ACCESS_KEY',
    'R2_BACKUP_SECRET_KEY',
    'BACKUP_BUCKET',
    'BACKUP_R2_ENDPOINT',
    'BACKUP_R2_ACCESS_KEY_ID',
    'BACKUP_R2_SECRET_ACCESS_KEY',
  ]) {
    assert.ok(opsValues[name], `${name} missing from ops Secret example`);
  }
  for (const name of [
    'APP_IMAGE',
    'WORKER_IMAGE',
    'TOOLS_IMAGE',
    'OPS_IMAGE',
  ]) {
    assert.equal(runtimeValues[name], undefined);
    assert.equal(opsValues[name], undefined);
  }
  assert.equal(runtimeValues.CADDY_BIND_IP, '0.0.0.0');
  assert.equal(runtimeValues.CADDY_HTTP_PORT, '80');
  assert.equal(runtimeValues.CADDY_HTTPS_PORT, '443');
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
    '#!/bin/sh\nif [ "$1" = "-p" ]; then printf \'22.22.0\\n\'; exit 0; fi\nprintf \'%s\\n\' "$*" > "$NODE_ARGS_FILE"\n'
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

test('CVM node runner fails closed when the installed Node path is missing', async () => {
  const directory = await mkdtemp(
    path.join(os.tmpdir(), 'staraigc-node-missing-')
  );
  const result = await run(
    path.join(root, 'deploy/cvm/node-run.sh'),
    ['-e', 'process.exit(0)'],
    { ...process.env, STARAIGC_ROOT: directory, NODE_BIN: '' }
  );

  assert.notEqual(result.code, 0);
  assert.match(result.stderr, /missing installed Node path/);
});

test('CVM node runner rejects Node versions below the project engine floor', async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'staraigc-node-old-'));
  const oldNode = path.join(directory, 'old-node');
  await executable(
    oldNode,
    '#!/bin/sh\nif [ "$1" = "-p" ]; then printf \'22.11.0\\n\'; exit 0; fi\n'
  );

  const result = await run(
    path.join(root, 'deploy/cvm/node-run.sh'),
    ['-e', 'process.exit(0)'],
    { ...process.env, NODE_BIN: oldNode }
  );

  assert.notEqual(result.code, 0);
  assert.match(result.stderr, /22\.12\.0/);
});

test('config refresh returns failure when the changed config cannot restart the service', async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'staraigc-refresh-'));
  const fakeBin = path.join(directory, 'fake-bin');
  const envFile = path.join(directory, '.env.production');
  const puller = path.join(directory, 'puller');
  const fakeNode = path.join(directory, 'fake-node');
  const systemctlLog = path.join(directory, 'systemctl.log');
  const appliedHashFile = path.join(directory, 'applied-config.sha256');
  const systemctlSuccessFile = path.join(directory, 'systemctl-success');
  await mkdir(fakeBin);
  await writeFile(envFile, 'VALUE=before\n');
  await executable(
    puller,
    `#!/bin/sh\nprintf 'VALUE=after\\n' > "${envFile}"\n`
  );
  await executable(fakeNode, '#!/bin/sh\nexec "$@"\n');
  await executable(
    path.join(fakeBin, 'systemctl'),
    `#!/bin/sh\nprintf '%s\\n' "$*" >> "${systemctlLog}"\nif [ -f "${systemctlSuccessFile}" ]; then exit 0; fi\nexit 17\n`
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
      STARAIGC_CONFIG_APPLIED_HASH_FILE: appliedHashFile,
    }
  );

  assert.notEqual(result.code, 0, `${result.stdout}\n${result.stderr}`);
  assert.equal(
    await readFile(systemctlLog, 'utf8'),
    'try-restart staraigc.service\n'
  );
  await assert.rejects(stat(appliedHashFile), { code: 'ENOENT' });

  await writeFile(systemctlSuccessFile, 'ready\n');
  const retry = await run(path.join(root, 'deploy/cvm/refresh-config.sh'), [], {
    ...process.env,
    PATH: `${fakeBin}:${process.env.PATH}`,
    STARAIGC_ENV_FILE: envFile,
    STARAIGC_CONFIG_PULLER: puller,
    STARAIGC_NODE_RUNNER: fakeNode,
    STARAIGC_CONFIG_APPLIED_HASH_FILE: appliedHashFile,
  });
  assert.equal(retry.code, 0, `${retry.stdout}\n${retry.stderr}`);
  assert.equal(
    await readFile(appliedHashFile, 'utf8'),
    `${createHash('sha256').update('VALUE=after\n').digest('hex')}\n`
  );

  const unchanged = await run(
    path.join(root, 'deploy/cvm/refresh-config.sh'),
    [],
    {
      ...process.env,
      PATH: `${fakeBin}:${process.env.PATH}`,
      STARAIGC_ENV_FILE: envFile,
      STARAIGC_CONFIG_PULLER: puller,
      STARAIGC_NODE_RUNNER: fakeNode,
      STARAIGC_CONFIG_APPLIED_HASH_FILE: appliedHashFile,
    }
  );
  assert.equal(unchanged.code, 0, `${unchanged.stdout}\n${unchanged.stderr}`);
  assert.equal(
    await readFile(systemctlLog, 'utf8'),
    'try-restart staraigc.service\ntry-restart staraigc.service\n'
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
    start,
    nodeRunner,
    configUnit,
  ] = await Promise.all([
    readFile('compose.prodlike.yml', 'utf8'),
    readFile('scripts/prodlike-smoke.mjs', 'utf8'),
    readFile('deploy/cvm/deploy.sh', 'utf8'),
    readFile('deploy/cvm/install.sh', 'utf8'),
    readFile('scripts/restore-check.mjs', 'utf8'),
    readFile('deploy/cvm/rollback.sh', 'utf8'),
    readFile('deploy/cvm/start.sh', 'utf8'),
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
  for (const script of [deploy, start, rollback]) {
    for (const profile of ['tools', 'backup', 'capacity', 'restore-check']) {
      assert.match(script, new RegExp(`--profile ${profile}`));
    }
  }
  assert.match(install, /tmp\/media/);
  assert.match(install, /node\.path/);
  assert.match(install, /process\.versions\.node/);
  assert.match(install, /node_minor/);
  assert.match(install, /22\.12\.0/);
  assert.match(nodeRunner, /node\.path/);
  assert.match(configUnit, /node-run\.sh/);
  assert.match(configUnit, /RemainAfterExit=yes/);
  assert.match(rollback, /RELEASE_SHA/);
  assert.match(restore, /--clean/);
  assert.match(restore, /ANALYZE/);
  assert.match(restore, /keyTableStats/);

  const rehearsal = await readFile('deploy/cvm/restore-rehearsal.sh', 'utf8');
  assert.match(rehearsal, /restore_postgres_data/);
  assert.match(rehearsal, /docker volume rm/);
});
