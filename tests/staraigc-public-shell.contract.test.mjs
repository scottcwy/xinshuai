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

test('public shell contract defines grouped navigation and official footer boundaries', async () => {
  const [content, navigation, footer, shell] = await Promise.all([
    read('src/blocks/staraigc/content.ts'),
    read('src/blocks/staraigc/navigation-hero.tsx'),
    read('src/blocks/staraigc/conversion.tsx'),
    read('src/components/staraigc/public-page-shell.tsx'),
  ]);

  for (const label of ['首页', '关于', '案例', 'AIGC学院', '联系我们']) {
    assert.match(content, new RegExp(label));
  }

  assert.match(content, /公司/);
  assert.match(content, /\/about/);
  assert.match(content, /团队/);
  assert.match(content, /\/team/);
  assert.match(content, /\/contact/);

  assert.match(navigation, /aria-expanded/);
  assert.match(navigation, /aria-controls/);

  assert.match(shell, /export function PublicPageShell/);
  assert.doesNotMatch(footer, /BuiltWithShipAny/);
});
