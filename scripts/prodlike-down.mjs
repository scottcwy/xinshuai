import { spawnSync } from 'node:child_process';

import {
  assertLocalComposeEnvironment,
  DEFAULT_ENV_FILE,
  getCommandEnvironment,
  getComposeCommand,
  getComposeEnvironment,
} from './prodlike-compose-config.mjs';

const envFile = process.env.OPS_COMPOSE_ENV_FILE || DEFAULT_ENV_FILE;
const composeEnvironment = getComposeEnvironment(envFile, process.env);
assertLocalComposeEnvironment(composeEnvironment);
const compose = getComposeCommand(envFile, composeEnvironment);

const result = spawnSync(
  'docker',
  [...compose, 'down', ...process.argv.slice(2)],
  {
    env: getCommandEnvironment(composeEnvironment),
    stdio: 'inherit',
  }
);

if (result.error) throw result.error;
process.exitCode = result.status ?? 1;
