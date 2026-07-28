import { spawnSync } from 'node:child_process';
import { readdirSync } from 'node:fs';

import { fixtureEnvironment } from './edge-fixture-config.mjs';

const BASE_URL = (
  process.env.EDGE_TEST_BASE_URL || 'http://localhost:3000'
).replace(/\/$/, '');
const env = {
  ...process.env,
  ...fixtureEnvironment(BASE_URL),
};

function run(args) {
  const result = spawnSync(process.execPath, args, {
    cwd: process.cwd(),
    env,
    stdio: 'inherit',
  });
  if (result.error) throw result.error;
  if (result.status !== 0) process.exit(result.status ?? 1);
}

run(['--import', 'tsx', 'tests/backend/edge-fixture-setup.mjs']);

const requestedFiles = process.argv.slice(2).filter((name) => name !== '--');
const testFiles = requestedFiles.length
  ? requestedFiles.map((name) =>
      name.includes('/') ? name : `tests/backend/${name}`
    )
  : readdirSync('tests/backend')
      .filter((name) => /^edge-.*\.test\.mjs$/.test(name))
      .sort()
      .map((name) => `tests/backend/${name}`);
run(['--import', 'tsx', '--test', '--test-concurrency=1', ...testFiles]);
