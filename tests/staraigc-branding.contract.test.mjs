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

test('public runtime copy does not embed the legacy brand', async () => {
  const paths = ['PRODUCT.md', ...(await collectText('src'))];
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

test('runtime logos and hero image consume published public content with static fallback', async () => {
  const [
    navigation,
    learnerShell,
    authShell,
    footer,
    contact,
    rootRoute,
    logo,
  ] = await Promise.all([
    readFile(new URL('src/blocks/staraigc/navigation-hero.tsx', root), 'utf8'),
    readFile(new URL('src/components/learner/learner-shell.tsx', root), 'utf8'),
    readFile(new URL('src/components/staraigc/auth-shell.tsx', root), 'utf8'),
    readFile(new URL('src/blocks/staraigc/conversion.tsx', root), 'utf8'),
    readFile(new URL('src/blocks/staraigc/contact-page.tsx', root), 'utf8'),
    readFile(new URL('src/routes/__root.tsx', root), 'utf8'),
    readFile(new URL('public/logo.png', root)),
  ]);

  const configured = /siteConfig\.data\?\.logoImage\?\.url \?\? '\/logo\.png'/;

  assert.match(navigation, configured);
  assert.match(
    navigation,
    /src=\{siteConfig\.data\?\.logoImage\?\.url \?\? '\/logo\.png'\}/
  );
  assert.match(navigation, /width=\{1886\}/);
  assert.match(navigation, /height=\{834\}/);
  assert.match(navigation, /content\.image \? \(/);
  assert.match(navigation, /src=\{content\.image\.url\}/);
  assert.match(learnerShell, /usePublicSiteConfig/);
  assert.match(learnerShell, configured);
  assert.match(authShell, /usePublicSiteConfig/);
  assert.match(authShell, configured);
  assert.match(footer, /usePublicSiteConfig/);
  // 方案A：页脚左下角不再渲染站点 logo（导航/登录/学员端仍由 siteConfig 驱动）。
  assert.doesNotMatch(footer, /site\.logoImage\.url/);
  assert.match(footer, /\{site\.footerText\}/);
  assert.match(footer, /social\.logoImage \? \(/);
  assert.match(footer, /src=\{social\.logoImage\.url\}/);
  assert.match(contact, /xiaohongshu\.logoImage \? \(/);
  assert.match(contact, /src=\{xiaohongshu\.logoImage\.url\}/);
  assert.match(rootRoute, /rel: 'icon', href: '\/favicon\.ico'/);
  assert.match(rootRoute, /href: '\/favicon-32x32\.png'/);
  assert.match(rootRoute, /href: '\/apple-touch-icon\.png'/);
  assert.deepEqual([...logo.subarray(1, 4)], [0x50, 0x4e, 0x47]);
  assert.ok(logo.readUInt32BE(16) > 0);
  assert.ok(logo.readUInt32BE(20) > 0);
  assert.equal(logo[25], 6);
});
