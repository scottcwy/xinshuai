import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const root = new URL('../', import.meta.url);

const read = (relativePath) => readFile(new URL(relativePath, root), 'utf8');

test('about page reproduces the complete MeeAi section sequence', async () => {
  const source = await read('src/blocks/staraigc/about-page.tsx');

  for (const section of [
    'about-hero',
    'about-manifesto',
    'about-impact',
    'about-milestones',
    'about-leadership',
    'about-network',
    'about-awards',
  ]) {
    assert.match(source, new RegExp(`data-section=["']${section}["']`));
  }

  assert.match(source, /<StarNavigation\s*\/>/);
  assert.match(source, /<StarEcosystemMarquee\s*\/>/);
  assert.match(source, /<ContactCTA\s*\/>/);
  assert.match(source, /<StarAIGCFooter\s*\/>/);
});

test('about page keeps the reference interactions and visual assets', async () => {
  const [source, assetScript] = await Promise.all([
    read('src/blocks/staraigc/about-page.tsx'),
    read('scripts/download-meeai-assets.mjs'),
  ]);

  assert.match(source, /setActiveAward/);
  assert.match(source, /about-img\.jpg/);
  assert.match(source, /team\/img-1\.jpg/);
  assert.doesNotMatch(source, /meeai-index2\/logos/);
  assert.match(assetScript, /images\/about-img\.jpg/);
  assert.match(assetScript, /images\/team\/img-3\.jpg/);
});
