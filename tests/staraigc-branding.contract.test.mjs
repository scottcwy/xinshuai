import assert from 'node:assert/strict';
import { readdir, readFile } from 'node:fs/promises';
import test from 'node:test';

const root = new URL('../', import.meta.url);
const textExtensions = new Set(['.css', '.md', '.mdx', '.ts', '.tsx']);

async function collectText(relativePath) {
  const url = new URL(relativePath, root);
  const entries = await readdir(url, { withFileTypes: true });
  const files = [];

  for (const entry of entries) {
    const childPath = `${relativePath}/${entry.name}`;
    if (entry.isDirectory()) {
      files.push(...(await collectText(childPath)));
      continue;
    }

    const extension = entry.name.slice(entry.name.lastIndexOf('.'));
    if (textExtensions.has(extension)) files.push(childPath);
  }

  return files;
}

test('public-facing copy uses the 浮光AIGC brand consistently', async () => {
  const paths = [
    'PRODUCT.md',
    ...(await collectText('docs')),
    ...(await collectText('src')),
  ];
  const contents = await Promise.all(
    paths.map(async (path) => ({
      path,
      content: await readFile(new URL(path, root), 'utf8'),
    }))
  );
  const legacyBrand = ['星', '枢'].join('');
  const legacyFiles = contents
    .filter(({ content }) => content.includes(legacyBrand))
    .map(({ path }) => path);
  const spacedFiles = contents
    .filter(({ content }) =>
      /浮光AIGC\s+(?=[\u3400-\u9fff，。｜])/u.test(content)
    )
    .map(({ path }) => path);

  assert.deepEqual(legacyFiles, []);
  assert.deepEqual(spacedFiles, []);
});

test('navigation, footer, and document metadata share the transparent PNG logo', async () => {
  const [navigation, footer, rootRoute, logo] = await Promise.all([
    readFile(new URL('src/blocks/staraigc/navigation-hero.tsx', root), 'utf8'),
    readFile(new URL('src/blocks/staraigc/conversion.tsx', root), 'utf8'),
    readFile(new URL('src/routes/__root.tsx', root), 'utf8'),
    readFile(new URL('public/logo.png', root)),
  ]);

  assert.match(navigation, /src=["']\/logo\.png["']/);
  assert.match(footer, /src=["']\/logo\.png["']/);
  assert.match(rootRoute, /rel: 'icon', href: '\/logo\.png'/);
  assert.deepEqual([...logo.subarray(1, 4)], [0x50, 0x4e, 0x47]);
  assert.equal(logo.readUInt32BE(16), 1254);
  assert.equal(logo.readUInt32BE(20), 1254);
  assert.equal(logo[25], 6);
});
