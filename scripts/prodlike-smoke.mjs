import { spawnSync } from 'node:child_process';
import { mkdirSync, readFileSync } from 'node:fs';

import { getComposeEnvironment } from './prodlike-compose-config.mjs';

const composeFile = 'compose.prodlike.yml';
const envFile =
  process.env.OPS_COMPOSE_ENV_FILE || 'deploy/compose.env.example';

function readEnvValue(name) {
  const line = readFileSync(envFile, 'utf8')
    .split('\n')
    .find((entry) => entry.startsWith(`${name}=`));
  return line?.slice(name.length + 1).trim() || '';
}

function run(command, args, options = {}) {
  const result = spawnSync(command, args, {
    cwd: process.cwd(),
    env: { ...process.env, ...options.env },
    stdio: 'inherit',
    timeout: options.timeout || 5 * 60_000,
  });
  if (result.error) throw result.error;
  if (result.status !== 0) {
    throw new Error(
      `${command} ${args.join(' ')} failed with ${result.status}`
    );
  }
}

function runCompose(args, options = {}) {
  return run('docker', [...compose, ...args], {
    ...options,
    env: { ...composeEnvironment, ...options.env },
  });
}

const compose = [
  'compose',
  '--env-file',
  envFile,
  '-f',
  composeFile,
  '--profile',
  'tools',
  '--profile',
  'backup',
  '--profile',
  'capacity',
];
const composeEnvironment = getComposeEnvironment(
  process.cwd(),
  process.env,
  envFile
);

mkdirSync(readEnvValue('MEDIA_TEMP_HOST_PATH') || './data/media-tmp', {
  recursive: true,
});

runCompose(['config', '--quiet']);
runCompose(['build', 'app', 'media-worker', 'migrate', 'backup'], {
  timeout: 20 * 60_000,
});
runCompose(
  ['up', '-d', '--wait', '--wait-timeout', '600', 'postgres', 'clamav'],
  { timeout: 11 * 60_000 }
);
runCompose(['run', '--rm', 'migrate']);
runCompose([
  'up',
  '-d',
  '--wait',
  '--wait-timeout',
  '180',
  'app',
  'media-worker',
]);
runCompose([
  'up',
  '-d',
  '--force-recreate',
  '--wait',
  '--wait-timeout',
  '180',
  'caddy',
]);

if (process.env.OPS_LOCAL_OPS_SMOKE === 'true') {
  runCompose(['run', '--rm', 'backup'], { timeout: 20 * 60_000 });
  runCompose(['run', '--rm', 'capacity'], { timeout: 20 * 60_000 });
}

const port = readEnvValue('CADDY_HTTP_PORT') || '8080';
run('pnpm', ['test:ops'], {
  env: {
    OPS_BASE_URL: process.env.OPS_BASE_URL || `http://127.0.0.1:${port}`,
    OPS_ALLOW_HTTP: 'true',
  },
});

runCompose(['ps', '--all']);
