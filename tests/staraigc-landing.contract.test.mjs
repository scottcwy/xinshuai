import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const root = new URL('../', import.meta.url);

async function read(relativePath) {
  try {
    return await readFile(new URL(relativePath, root), 'utf8');
  } catch (error) {
    if (error?.code === 'ENOENT') return '';
    throw error;
  }
}

test('homepage assembles the StarAIGC landing experience', async () => {
  const route = await read('src/routes/index.tsx');

  assert.match(route, /StarAIGCLanding/);
  assert.doesNotMatch(route, /<Pricing\s*\/>/);
});

test('landing content keeps the approved navigation and conversion destination', async () => {
  const content = await read('src/blocks/staraigc/content.ts');

  for (const label of ['首页', '关于', '案例', 'AIGC学院', '联系我们']) {
    assert.match(content, new RegExp(label));
  }

  assert.match(content, /让 AI 进入真实业务现场/);
  assert.match(content, /\/contact/);
});

test('the clone is split into independently styled section groups', async () => {
  const files = [
    'src/blocks/staraigc/navigation-hero.tsx',
    'src/blocks/staraigc/training-showcase.tsx',
    'src/blocks/staraigc/academy-proof.tsx',
    'src/blocks/staraigc/conversion.tsx',
  ];

  for (const file of files) {
    const source = await read(file);
    assert.match(source, /export function/);
  }
});
