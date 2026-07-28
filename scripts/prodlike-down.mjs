import { spawnSync } from 'node:child_process';

import { getComposeEnvironment } from './prodlike-compose-config.mjs';

const composeFile = 'compose.prodlike.yml';
const envFile =
  process.env.OPS_COMPOSE_ENV_FILE || 'deploy/compose.env.example';
const composeEnvironment = getComposeEnvironment(
  process.cwd(),
  process.env,
  envFile
);

const result = spawnSync(
  'docker',
  [
    'compose',
    '--env-file',
    envFile,
    '-f',
    composeFile,
    'down',
    ...process.argv.slice(2),
  ],
  { env: composeEnvironment, stdio: 'inherit' }
);

if (result.error) throw result.error;
process.exitCode = result.status ?? 1;
