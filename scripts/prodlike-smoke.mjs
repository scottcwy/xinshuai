import { spawnSync } from 'node:child_process';
import { mkdirSync } from 'node:fs';

import {
  assertCanonicalLocalWorktree,
  assertLocalComposeEnvironment,
  DEFAULT_ENV_FILE,
  getCommandEnvironment,
  getComposeCommand,
  getComposeEnvironment,
  getDockerInfoCommand,
} from './prodlike-compose-config.mjs';

const envFile = process.env.OPS_COMPOSE_ENV_FILE || DEFAULT_ENV_FILE;
const composeEnvironment = getComposeEnvironment(envFile, process.env);
assertLocalComposeEnvironment(composeEnvironment);
assertCanonicalLocalWorktree(process.cwd());
const compose = getComposeCommand(envFile, composeEnvironment);
const commandEnvironment = getCommandEnvironment(composeEnvironment);

function run(command, args, options = {}) {
  const result = spawnSync(command, args, {
    cwd: process.cwd(),
    env: options.env || commandEnvironment,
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
    env: commandEnvironment,
  });
}

mkdirSync(composeEnvironment.MEDIA_TEMP_HOST_PATH, { recursive: true });

run('docker', getDockerInfoCommand(composeEnvironment));
runCompose(['config', '--quiet']);
runCompose(['build', 'app', 'media-worker', 'migrate'], {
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
  '--force-recreate',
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

run('pnpm', ['test:ops'], {
  env: getCommandEnvironment(
    {},
    {
      OPS_BASE_URL: composeEnvironment.OPS_BASE_URL,
      OPS_ALLOW_HTTP: 'true',
      OPS_EXPECTED_REVISION: composeEnvironment.BUILD_REVISION,
    }
  ),
});

runCompose(['ps', '--all']);
