import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const root = new URL('../', import.meta.url);
const read = (path) => readFile(new URL(path, root), 'utf8');

test('homepage lets the orb animate without presentation overrides', async () => {
  const landing = await read('src/blocks/staraigc/landing.tsx');

  assert.doesNotMatch(landing, /fixedTime=/);
  assert.doesNotMatch(landing, /className=["']staraigc-hero-orb["']/);
  assert.doesNotMatch(landing, /speed=\{0\.35\}/);
  assert.doesNotMatch(landing, /rotationSpeed=\{0\.35\}/);
  assert.doesNotMatch(landing, /blurStrength=\{48\}/);
});

test('academy, contact, and portfolio pages mount the fixed WebGL orb background', async () => {
  const pages = await Promise.all([
    read('src/blocks/staraigc/academy-page.tsx'),
    read('src/blocks/staraigc/contact-page.tsx'),
    read('src/blocks/staraigc/portfolio-page.tsx'),
  ]);

  for (const page of pages) {
    assert.match(
      page,
      /<OrbBackground[\s\S]*?position=["']fixed["'][\s\S]*?\/>/
    );
    assert.equal((page.match(/<OrbBackground\b/g) ?? []).length, 1);
  }

  assert.match(
    pages[2],
    /<OrbBackground\s+position="fixed"\s+className="mee-about-orb"\s+speed=\{0\.42\}\s+rotationSpeed=\{0\.32\}\s+starCount=\{125\}\s+starSpeed=\{0\.35\}/s
  );
});
