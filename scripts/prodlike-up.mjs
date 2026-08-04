import { spawnSync } from 'node:child_process';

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

const dockerInfo = spawnSync(
  'docker',
  getDockerInfoCommand(composeEnvironment),
  {
    env: getCommandEnvironment(composeEnvironment),
    stdio: 'inherit',
  }
);
if (dockerInfo.error) throw dockerInfo.error;
if (dockerInfo.status !== 0) process.exitCode = dockerInfo.status ?? 1;

if (process.exitCode) process.exit();

const result = spawnSync(
  'docker',
  [...compose, 'up', '-d', '--build', ...process.argv.slice(2)],
  {
    env: getCommandEnvironment(composeEnvironment),
    stdio: 'inherit',
  }
);

if (result.error) throw result.error;
process.exitCode = result.status ?? 1;
