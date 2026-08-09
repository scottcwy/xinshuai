import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const root = new URL('../', import.meta.url);

test('footer renders the configured ICP filing number and optional link', async () => {
  const source = await readFile(
    new URL('src/blocks/staraigc/conversion.tsx', root),
    'utf8'
  );

  assert.match(source, /icpNumber: null/);
  assert.match(source, /icpUrl: null/);
  assert.match(source, /site\.icpNumber \? \(/);
  assert.match(source, /site\.icpUrl \? \(/);
  assert.match(source, /href=\{site\.icpUrl\}/);
  assert.match(source, /target="_blank"/);
  assert.match(source, /rel="noopener noreferrer"/);
  assert.match(source, /\{site\.icpNumber\}/);
});
