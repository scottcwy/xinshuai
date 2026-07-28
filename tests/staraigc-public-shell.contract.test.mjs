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

test('public shell contract defines direct navigation and official footer boundaries', async () => {
  const [content, navigation, footer, shell] = await Promise.all([
    read('src/blocks/staraigc/content.ts'),
    read('src/blocks/staraigc/navigation-hero.tsx'),
    read('src/blocks/staraigc/conversion.tsx'),
    read('src/components/staraigc/public-page-shell.tsx'),
  ]);

  for (const label of ['首页', '关于', 'TV', 'AIGC学院', '联系我们']) {
    assert.match(content, new RegExp(label));
  }

  assert.match(content, /label: 'TV', href: '\/portfolio'/);
  assert.doesNotMatch(content, /label: '案例', href: '\/portfolio'/);
  assert.match(content, /\/about/);
  assert.match(content, /\/contact/);

  assert.doesNotMatch(
    navigation,
    /aboutNavItems|desktopAboutOpen|mobileAboutOpen/
  );
  assert.doesNotMatch(navigation, /ChevronDown/);
  assert.match(
    navigation,
    /staraigc-nav-consultation[^"']*max-\[479px\]:hidden/
  );

  assert.match(shell, /export function PublicPageShell/);
  assert.doesNotMatch(footer, /BuiltWithShipAny/);
  assert.match(footer, /业务咨询/);
  for (const platform of ['视频号', '小红书', '抖音', 'X']) {
    assert.match(footer, new RegExp(`${platform}:`));
  }
  assert.match(footer, /usePublicSocialAccounts/);
  assert.match(footer, /socialAccounts\.data/);
  assert.match(footer, /M19\.194 3\.181c1\.162-\.47/);
  assert.doesNotMatch(footer, /BilibiliIcon|label: 'B站'/);
  assert.doesNotMatch(footer, /Facebook|Instagram|LinkedIn/);
  assert.doesNotMatch(footer, /课程咨询现已开放|AIGC 实战培训品牌站/);
});
