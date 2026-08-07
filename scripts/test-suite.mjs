import { spawnSync } from 'node:child_process';
import { readdirSync } from 'node:fs';
import { relative, resolve } from 'node:path';

const BACKEND_TEST_ROOT = 'tests/backend/';

function collectTestFiles(root, extensions) {
  const files = [];
  const directory = resolve(root);

  function visit(currentDirectory) {
    const entries = readdirSync(currentDirectory, { withFileTypes: true }).sort(
      (left, right) => left.name.localeCompare(right.name)
    );

    for (const entry of entries) {
      const absolutePath = resolve(currentDirectory, entry.name);
      if (entry.isDirectory()) {
        visit(absolutePath);
        continue;
      }

      if (!extensions.some((extension) => entry.name.endsWith(extension))) {
        continue;
      }

      const relativePath = relative(process.cwd(), absolutePath).replaceAll(
        '\\',
        '/'
      );
      if (!relativePath.startsWith(BACKEND_TEST_ROOT)) {
        files.push(relativePath);
      }
    }
  }

  visit(directory);
  return files;
}

const testFiles = [
  ...collectTestFiles('tests', ['.test.ts', '.test.mjs']),
  ...collectTestFiles('src', ['.test.ts']),
];

const tsxCommand = process.platform === 'win32' ? 'tsx.cmd' : 'tsx';
const result = spawnSync(tsxCommand, ['--test', ...testFiles], {
  cwd: process.cwd(),
  env: process.env,
  stdio: 'inherit',
});

if (result.error) {
  console.error(`Unable to start ${tsxCommand}: ${result.error.message}`);
  process.exit(1);
}

process.exit(result.status ?? 1);
