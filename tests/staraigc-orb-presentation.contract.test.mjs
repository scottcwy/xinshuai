import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const root = new URL('../', import.meta.url);
const read = (path) => readFile(new URL(path, root), 'utf8');

test('homepage pins the original soft orb phase without presentation overrides', async () => {
  const hero = await read('src/blocks/staraigc/navigation-hero.tsx');

  assert.match(hero, /fixedTime=\{2\.1\}/);
  assert.doesNotMatch(hero, /className=["']staraigc-hero-orb["']/);
  assert.doesNotMatch(hero, /speed=\{0\.35\}/);
  assert.doesNotMatch(hero, /rotationSpeed=\{0\.35\}/);
  assert.doesNotMatch(hero, /blurStrength=\{48\}/);
});
