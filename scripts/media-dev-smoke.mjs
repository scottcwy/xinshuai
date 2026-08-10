#!/usr/bin/env node
/**
 * Media Dev pipeline — real E2E smoke runner.
 *
 * Runs tests/backend/media-dev-pipeline-smoke.test.mjs against real local
 * dependencies:
 *   - PostgreSQL 16 (dedicated disposable container)
 *   - ClamAV (dedicated disposable container, path-scans the shared temp dir)
 *   - ffmpeg/ffprobe (from the staraigc-media-worker:prodlike image)
 *   - Tencent COS (real STS multipart upload; credentials from .env.local)
 *
 * The dedicated test video from the frozen spec is used by default:
 *   /Users/macbookpro/Desktop/d520006e76c6428570530a85a77c6979.mp4
 *
 * Usage:
 *   pnpm exec tsx scripts/media-dev-smoke.mjs            # real E2E
 *   pnpm exec tsx scripts/media-dev-smoke.mjs --mode regression  # DB fault injection only
 *   MEDIA_E2E_TEST_VIDEO=/path/to/video.mp4 pnpm exec tsx scripts/media-dev-smoke.mjs
 *
 * Safety: creates and deletes only disposable containers/networks and
 * UUID-scoped COS objects; never prints credentials, tokens or DATABASE_URL.
 */
import { spawnSync } from 'node:child_process';
import { randomBytes, randomUUID } from 'node:crypto';
import {
  chmodSync,
  copyFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  statSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs';
import { join } from 'node:path';

const ROOT = process.cwd();
const ENV_LOCAL = join(ROOT, '.env.local');
const SPEC_VIDEO =
  '/Users/macbookpro/Desktop/d520006e76c6428570530a85a77c6979.mp4';
const VIDEO = (process.env.MEDIA_E2E_TEST_VIDEO || SPEC_VIDEO).trim();
const WORKER_IMAGE =
  process.env.MEDIA_E2E_WORKER_IMAGE || 'staraigc-media-worker:prodlike';
const POSTGRES_IMAGE =
  'postgres:16.10-alpine@sha256:ab8380566c3ea09690a9ecaa85a59d82bfc6eb86744151a2a54335866c83a3e9';
const CLAMAV_IMAGE =
  'clamav/clamav:stable@sha256:83130a3b60654a4f226feffea549792cfcf28ea6b9de1dee210c8064cd114006';
const NETWORK_PREFIX = 'staraigc-media-smoke';
const RUN_ID = randomUUID().slice(0, 8);
const NETWORK = `${NETWORK_PREFIX}-${RUN_ID}`;
const PG_CONTAINER = `${NETWORK}-pg`;
const CLAMAV_CONTAINER = `${NETWORK}-clamav`;
const CVM_DNS = ['--dns', '183.60.83.19', '--dns', '183.60.82.98'];
const TEMP_HOST_DIR = join(ROOT, 'data', 'media-tmp');
const DB_NAME = 'staraigc_smoke';
const DB_USER = 'staraigc';
const DB_PASSWORD = randomBytes(12).toString('hex');
const DB_AUTH = `${DB_USER}:${DB_PASSWORD}`;
const DB_URL = `postgres://${DB_AUTH}@${PG_CONTAINER}:5432/${DB_NAME}`;

const mode =
  (process.argv.find((a) => a.startsWith('--mode=')) || '').split('=')[1] ||
  'real';
if (!['real', 'regression'].includes(mode)) {
  console.error(`Unknown mode: ${mode}`);
  process.exit(2);
}

function docker(args, options = {}) {
  const result = spawnSync('docker', args, { stdio: 'inherit', ...options });
  if (result.error) throw result.error;
  return result.status ?? 1;
}

function loadEnvFile(filePath) {
  const env = {};
  if (!existsSync(filePath)) return env;
  for (const line of readFileSync(filePath, 'utf8').split('\n')) {
    const match = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (!match) continue;
    let value = match[2].trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    env[match[1]] = value;
  }
  return env;
}

function writeEnvFile(entries) {
  const envFile = join(TEMP_HOST_DIR, `smoke-env-${RUN_ID}.env`);
  writeFileSync(
    envFile,
    entries.map(([key, value]) => `${key}=${value}`).join('\n'),
    {
      mode: 0o600,
    }
  );
  return envFile;
}

function preflight() {
  const problems = [];
  if (!existsSync(ENV_LOCAL))
    problems.push('.env.local missing (COS credentials)');
  const env = loadEnvFile(ENV_LOCAL);
  if (!env.COS_BUCKET || !env.COS_SECRET_ID || !env.COS_SECRET_KEY) {
    problems.push(
      '.env.local must define COS_BUCKET/COS_SECRET_ID/COS_SECRET_KEY'
    );
  }
  if (
    !env.R2_PRIVATE_BUCKET ||
    !env.R2_PRIVATE_ENDPOINT ||
    !env.R2_PRIVATE_ACCESS_KEY ||
    !env.R2_PRIVATE_SECRET_KEY
  ) {
    problems.push('.env.local must define R2_PRIVATE_* credentials');
  }
  if (env.COS_BUCKET !== env.R2_PRIVATE_BUCKET) {
    problems.push('COS_BUCKET must equal R2_PRIVATE_BUCKET');
  }
  if (mode === 'real' && !existsSync(VIDEO)) {
    problems.push(`test video not found: ${VIDEO}`);
  }
  if (
    mode === 'real' &&
    existsSync(VIDEO) &&
    statSync(VIDEO).size < 1024 * 1024
  ) {
    problems.push('test video is suspiciously small');
  }
  const dockerInfo = spawnSync('docker', ['info'], { stdio: 'pipe' });
  if (dockerInfo.status !== 0) problems.push('docker daemon unavailable');
  const imageCheck = spawnSync('docker', ['image', 'inspect', WORKER_IMAGE], {
    stdio: 'pipe',
  });
  if (imageCheck.status !== 0) {
    problems.push(
      `worker image missing: ${WORKER_IMAGE} (build with: pnpm ops:local:up or docker compose build media-worker)`
    );
  }
  if (problems.length) {
    for (const problem of problems) console.error(`preflight: ${problem}`);
    return false;
  }
  mkdirSync(TEMP_HOST_DIR, { recursive: true });
  if (mode === 'real') {
    // Docker Desktop cannot reliably bind-mount files from the user's
    // Desktop (macOS TCC); stage a copy under the project scratch dir.
    const fixtureDest = join(TEMP_HOST_DIR, 'fixture.mp4');
    if (existsSync(fixtureDest)) unlinkSync(fixtureDest);
    copyFileSync(VIDEO, fixtureDest);
    chmodSync(fixtureDest, 0o644);
    // The dedicated asset is 30 minutes long; generate a 10s clip for the
    // FFmpeg/HLS path so the emulated transcode stays within test time.
    const transcodeOut = join(TEMP_HOST_DIR, 'transcode-fixture.mp4');
    if (!existsSync(transcodeOut)) {
      const generated = spawnSync(
        'docker',
        [
          'run',
          '--rm',
          '-v',
          `${TEMP_HOST_DIR}:/media`,
          '-v',
          `${VIDEO}:/src.mp4:ro`,
          WORKER_IMAGE,
          'ffmpeg',
          '-y',
          '-loglevel',
          'error',
          '-i',
          '/src.mp4',
          '-t',
          '10',
          '-vf',
          'scale=960:544',
          '-c:v',
          'libx264',
          '-preset',
          'ultrafast',
          '-crf',
          '28',
          '-c:a',
          'aac',
          '-b:a',
          '64k',
          '/media/transcode-fixture.mp4',
        ],
        { stdio: 'inherit' }
      );
      if (generated.status !== 0) {
        throw new Error('failed to generate transcode fixture');
      }
    }
  }
  return true;
}

function waitForDockerHealth(container, timeoutMs = 180_000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const result = spawnSync(
      'docker',
      [
        'inspect',
        '--format',
        '{{if .State.Health}}{{.State.Health.Status}}{{else}}running{{end}}',
        container,
      ],
      { stdio: 'pipe' }
    );
    const status = result.stdout.toString().trim();
    if (status === 'healthy') return true;
    if (status === 'unhealthy') {
      console.error(`${container} became unhealthy`);
      return false;
    }
    spawnSync('sleep', ['2']);
  }
  console.error(`${container} did not become healthy in time`);
  return false;
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
async function stabilizeClamAv() {
  // freshclam can restart clamd once after the first signature update, which
  // briefly refuses connections; require two consecutive clean scans.
  const probeArgs = [
    'run',
    '--rm',
    '--network',
    NETWORK,
    '--platform',
    'linux/amd64',
    ...CVM_DNS,
    '-v',
    `${ROOT}/src:/app/src:ro`,
    '-v',
    `${ROOT}/tsconfig.json:/app/tsconfig.json:ro`,
    '-v',
    `${TEMP_HOST_DIR}:/opt/staraigc/tmp/media:ro`,
    '-e',
    `MEDIA_CLAMAV_HOST=${CLAMAV_CONTAINER}`,
    '-e',
    'MEDIA_CLAMAV_PORT=3310',
    '-e',
    'MEDIA_TEMP_DIR=/opt/staraigc/tmp/media',
    '--entrypoint',
    'node',
    WORKER_IMAGE,
    '--import',
    'tsx',
    '-e',
    "const {createClamAvFileScanner}=await import('/app/src/modules/media/clamav.ts');const r=await createClamAvFileScanner().scan('/opt/staraigc/tmp/media/transcode-fixture.mp4');console.log(r.status);process.exit(r.status==='clean'?0:1);",
  ];
  let cleanStreak = 0;
  for (let round = 0; round < 6 && cleanStreak < 2; round++) {
    const result = spawnSync('docker', probeArgs, { stdio: 'pipe' });
    const ok =
      result.status === 0 && result.stdout.toString().includes('clean');
    if (ok) cleanStreak += 1;
    else cleanStreak = 0;
    if (cleanStreak < 2) await sleep(10_000);
  }
  if (cleanStreak < 2) throw new Error('ClamAV did not stabilize');
}

async function main() {
  console.log(`[media-dev-smoke] mode=${mode} network=${NETWORK}`);
  if (!preflight()) process.exit(2);

  let exitCode = 1;
  try {
    docker(['network', 'create', NETWORK]);

    // Dedicated PostgreSQL
    docker([
      'run',
      '-d',
      '--rm',
      '--name',
      PG_CONTAINER,
      '--network',
      NETWORK,
      ...CVM_DNS,
      '--platform',
      'linux/amd64',
      '-e',
      `POSTGRES_DB=${DB_NAME}`,
      '-e',
      `POSTGRES_USER=${DB_USER}`,
      '-e',
      `POSTGRES_PASSWORD=${DB_PASSWORD}`,
      '--health-cmd',
      'pg_isready -U staraigc -d staraigc_smoke',
      '--health-interval',
      '2s',
      '--health-timeout',
      '2s',
      '--health-retries',
      '60',
      '--health-start-period',
      '5s',
      POSTGRES_IMAGE,
    ]);
    if (!waitForDockerHealth(PG_CONTAINER)) return 2;

    // Dedicated ClamAV (path-scans the shared temp dir)
    if (mode === 'real') {
      docker([
        'run',
        '-d',
        '--rm',
        '--name',
        CLAMAV_CONTAINER,
        '--network',
        NETWORK,
        ...CVM_DNS,
        '--platform',
        'linux/amd64',
        '-v',
        `${TEMP_HOST_DIR}:/opt/staraigc/tmp/media:ro`,
        '-e',
        'CLAMAV_NO_FRESHCLAMD=true',
        '--health-cmd',
        'clamdcheck.sh',
        '--health-interval',
        '3s',
        '--health-timeout',
        '3s',
        '--health-retries',
        '140',
        '--health-start-period',
        '15s',
        CLAMAV_IMAGE,
      ]);
      if (!waitForDockerHealth(CLAMAV_CONTAINER)) return 2;
      await stabilizeClamAv();
    }

    // Migrate the dedicated database using the worker/tools image.
    const migrateEnvFile = writeEnvFile([
      ['DATABASE_URL', DB_URL],
      ['DATABASE_PROVIDER', 'postgres'],
      ['STARAIGC_ENV', 'local-dev'],
      ['NODE_ENV', 'development'],
    ]);
    const migrateArgs = [
      'run',
      '--rm',
      '--network',
      NETWORK,
      '--user',
      '0',
      ...CVM_DNS,
      '--env-file',
      migrateEnvFile,
      '-v',
      `${ROOT}/src:/app/src:ro`,
      '-v',
      `${ROOT}/drizzle:/app/drizzle:ro`,
      '-v',
      `${ROOT}/drizzle.config.ts:/app/drizzle.config.ts:ro`,
      '-v',
      `${ROOT}/tsconfig.json:/app/tsconfig.json:ro`,
      WORKER_IMAGE,
      'pnpm',
      'exec',
      'drizzle-kit',
      'migrate',
      '--config=drizzle.config.ts',
    ];
    const migrateResult = spawnSync('docker', migrateArgs, {
      stdio: 'inherit',
    });
    if (migrateResult.status !== 0) {
      console.error('[media-dev-smoke] migration failed');
      return 2;
    }

    // Run the smoke suite inside the worker image (has ffmpeg/ffprobe + tsx).
    const testEnvFile = writeEnvFile([
      ...Object.entries(loadEnvFile(ENV_LOCAL)),
      ['DATABASE_URL', DB_URL],
      ['DATABASE_PROVIDER', 'postgres'],
      ['DB_SINGLETON_ENABLED', 'true'],
      ['DB_MAX_CONNECTIONS', '5'],
      ['MEDIA_TEMP_DIR', '/opt/staraigc/tmp/media'],
      ['MEDIA_CLAMAV_HOST', CLAMAV_CONTAINER],
      ['MEDIA_CLAMAV_PORT', '3310'],
      ['MEDIA_FFMPEG_PATH', 'ffmpeg'],
      ['MEDIA_FFPROBE_PATH', 'ffprobe'],
      ['MEDIA_PLAYBACK_SECRET', 'media-dev-smoke-playback-secret-only'],
      ['STARAIGC_ENV', 'local-dev'],
      ['NODE_ENV', 'development'],
      ...(mode === 'real'
        ? [
            ['MEDIA_E2E_REAL', '1'],
            ['MEDIA_E2E_TEST_VIDEO', '/opt/e2e/fixture.mp4'],
            ['MEDIA_E2E_TRANSCODE_VIDEO', '/opt/e2e/transcode-fixture.mp4'],
          ]
        : []),
    ]);
    const testArgs = [
      'run',
      '--rm',
      '--network',
      NETWORK,
      '--user',
      '0',
      ...CVM_DNS,
      '--env-file',
      testEnvFile,
      '-v',
      `${ROOT}/src:/app/src:ro`,
      '-v',
      `${ROOT}/tests:/app/tests:ro`,
      '-v',
      `${ROOT}/tsconfig.json:/app/tsconfig.json:ro`,
      '-v',
      `${ROOT}/package.json:/app/package.json:ro`,
      '-v',
      `${TEMP_HOST_DIR}:/opt/staraigc/tmp/media`,
      ...(mode === 'real'
        ? [
            '-v',
            `${TEMP_HOST_DIR}/fixture.mp4:/opt/e2e/fixture.mp4:ro`,
            '-v',
            `${TEMP_HOST_DIR}/transcode-fixture.mp4:/opt/e2e/transcode-fixture.mp4:ro`,
          ]
        : []),
      WORKER_IMAGE,
      'pnpm',
      'exec',
      'tsx',
      '--test',
      'tests/backend/media-dev-pipeline-smoke.test.mjs',
    ];
    exitCode = spawnSync('docker', testArgs, { stdio: 'inherit' }).status ?? 1;
  } catch (error) {
    console.error('[media-dev-smoke]', error.message);
  } finally {
    // Teardown: dispose only the containers/networks created by this run.
    spawnSync('docker', ['rm', '--force', CLAMAV_CONTAINER], {
      stdio: 'ignore',
    });
    spawnSync('docker', ['rm', '--force', PG_CONTAINER], { stdio: 'ignore' });
    spawnSync('docker', ['network', 'rm', NETWORK], { stdio: 'ignore' });
    try {
      unlinkSync(join(TEMP_HOST_DIR, `smoke-env-${RUN_ID}.env`));
    } catch {}
  }
  console.log(`[media-dev-smoke] exit=${exitCode}`);
  return exitCode;
}

main()
  .then((code) => process.exit(code ?? 1))
  .catch((error) => {
    console.error(error);
    process.exit(1);
  });
