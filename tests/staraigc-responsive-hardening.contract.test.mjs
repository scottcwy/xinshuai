import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const root = new URL('../', import.meta.url);
const read = (path) => readFile(new URL(path, root), 'utf8');

test('tablet academy layout keeps the intro contained and courses two-column', async () => {
  const styles = await read('src/styles/globals.css');
  const tabletStyles = styles.match(
    /@media \(max-width:\s*991px\)\s*\{([\s\S]*?)\n  \}\n  @media \(max-width:\s*767px\)/
  )?.[1];

  assert.ok(tabletStyles);
  assert.match(
    tabletStyles,
    /\.staraigc-academy-intro\s*\{[^}]*grid-template-columns:\s*1fr/
  );
  assert.match(
    tabletStyles,
    /\.staraigc-academy-intro p,[\s\S]*?\.staraigc-academy-intro \.staraigc-primary\s*\{[^}]*grid-column:\s*1/
  );
});

test('mobile backgrounds cap rendering cost and suspend inactive animation', async () => {
  const source = await read('src/components/visuals/orb-background.tsx');

  assert.match(source, /width <= 767/);
  assert.match(
    source,
    /Math\.min\(\s*window\.devicePixelRatio \|\| 1,\s*isMobile \? 1\.5 : 2\s*\)/
  );
  assert.match(source, /Math\.max\(24, Math\.round\(starCount \* 0\.6\)\)/);
  assert.match(source, /document\.visibilityState === 'visible'/);
  assert.match(source, /document\.addEventListener\('visibilitychange'/);
  assert.match(source, /if \(isReducedMotion\) return/);
});

test('mobile touch targets and filter affordance meet the responsive spec', async () => {
  const [navigation, conversion, landingSections, styles] = await Promise.all([
    read('src/blocks/staraigc/navigation-hero.tsx'),
    read('src/blocks/staraigc/conversion.tsx'),
    read('src/blocks/staraigc/company-sections.tsx'),
    read('src/styles/globals.css'),
  ]);

  assert.match(navigation, /className="inline-flex size-11/);
  assert.match(conversion, /className="grid size-11/);
  assert.match(
    landingSections,
    /className="mt-5 inline-flex min-h-11 items-center gap-2 py-2/
  );
  assert.match(styles, /\.staraigc-filter-shell::after/);
  assert.match(styles, /min-height:\s*2\.75rem/);
});

test('below-fold images use native lazy loading', async () => {
  const [mediaFrame, about] = await Promise.all([
    read('src/components/staraigc/media-frame.tsx'),
    read('src/blocks/staraigc/about-page.tsx'),
  ]);

  assert.match(mediaFrame, /loading="lazy"/);
  assert.match(mediaFrame, /decoding="async"/);
  assert.equal((about.match(/loading="lazy"/g) ?? []).length, 2);
  assert.equal((about.match(/decoding="async"/g) ?? []).length, 2);
});

test('about mobile hero uses viewport-aware natural height', async () => {
  const styles = await read('src/styles/globals.css');

  assert.doesNotMatch(styles, /\.mee-about-hero\s*\{[^}]*min-height:\s*844px/s);
  assert.match(
    styles,
    /@media \(max-width:\s*767px\)[\s\S]*?\.mee-about-hero\s*\{[^}]*min-height:\s*100svh/
  );
});
