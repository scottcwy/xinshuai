import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const root = new URL('../../', import.meta.url);

test('development startup selects the schema for the configured database', async () => {
  const packageJson = JSON.parse(
    await readFile(new URL('package.json', root), 'utf8')
  );

  assert.equal(packageJson.scripts.predev, 'node scripts/db-setup.mjs');
});
