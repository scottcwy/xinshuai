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
  const [source, cloudSource, assetScript] = await Promise.all([
    read('src/blocks/staraigc/about-page.tsx'),
    read('src/components/visuals/cloud-drift.tsx'),
    read('scripts/download-meeai-assets.mjs'),
  ]);

  assert.match(source, /setActiveAward/);
  assert.match(source, /<CloudDrift\s*\/>/);
  assert.match(source, /about-img\.jpg/);
  assert.match(source, /team\/img-1\.jpg/);
  assert.doesNotMatch(source, /meeai-index2\/logos/);
  assert.match(cloudSource, /duration = 70/);
  assert.match(cloudSource, /mee-about-cloud-drift/);
  assert.match(assetScript, /images\/bg-cloud\.png/);
  assert.match(assetScript, /images\/about-img\.jpg/);
  assert.match(assetScript, /images\/team\/img-3\.jpg/);
});

test('about page uses the shared reveal and pointer glow motion primitives', async () => {
  const [source, motionSource, styles] = await Promise.all([
    read('src/blocks/staraigc/about-page.tsx'),
    read('src/components/motion/reveal.tsx'),
    read('src/styles/globals.css'),
  ]);

  assert.match(source, /from ['"]@\/components\/motion\/reveal['"]/);
  assert.match(source, /<Reveal/);
  assert.match(source, /usePointerGlow/);
  assert.match(source, /<AnimatePresence\s+mode=["']wait["']/);

  assert.match(motionSource, /useInView/);
  assert.match(motionSource, /useReducedMotion/);
  assert.match(motionSource, /initial=\{false\}/);
  assert.match(motionSource, /once:\s*true/);

  assert.match(styles, /--motion-pointer-x/);
  assert.match(styles, /radial-gradient\(/);
  assert.match(styles, /prefers-reduced-motion:\s*reduce/);
});
