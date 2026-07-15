import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const root = new URL('../', import.meta.url);
const read = (path) => readFile(new URL(path, root), 'utf8');

test('homepage pins the original soft orb phase without presentation overrides', async () => {
  const landing = await read('src/blocks/staraigc/landing.tsx');

  assert.match(landing, /fixedTime=\{2\.1\}/);
  assert.doesNotMatch(landing, /className=["']staraigc-hero-orb["']/);
  assert.doesNotMatch(landing, /speed=\{0\.35\}/);
  assert.doesNotMatch(landing, /rotationSpeed=\{0\.35\}/);
  assert.doesNotMatch(landing, /blurStrength=\{48\}/);
});
