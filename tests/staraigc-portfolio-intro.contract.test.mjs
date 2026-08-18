import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const root = new URL('../', import.meta.url);

test('TV replaces its former image intro with the shared hero starfield', async () => {
  const [page, hero, shell, styles] = await Promise.all([
    readFile(new URL('src/blocks/staraigc/portfolio-page.tsx', root), 'utf8'),
    readFile(new URL('src/components/staraigc/cloud-hero.tsx', root), 'utf8'),
    readFile(
      new URL('src/components/staraigc/public-page-shell.tsx', root),
      'utf8'
    ),
    readFile(new URL('src/styles/globals.css', root), 'utf8'),
  ]);

  assert.match(page, /<CloudHero/);
  assert.match(page, /variant="stars"/);
  assert.match(page, /contentId="portfolio-cases"/);
  assert.match(page, /actionHref="\#portfolio-cases"/);
  assert.doesNotMatch(page, /PortfolioIntro/);
  assert.match(hero, /mee-about-hero/);
  assert.match(hero, /<CloudDrift variant=\{variant\} \/>/);
  assert.match(shell, /lead\?: ReactNode/);
  assert.match(shell, /id=\{contentId\}/);
  assert.match(shell, /{lead}/);
  assert.doesNotMatch(styles, /staraigc-portfolio-service-hero\.jpg/);
  assert.doesNotMatch(styles, /\.staraigc-portfolio-intro/);
});

test('TV starfield hero plays the packaged video behind the preserved mask', async () => {
  const [drift, styles] = await Promise.all([
    readFile(new URL('src/components/visuals/cloud-drift.tsx', root), 'utf8'),
    readFile(new URL('src/styles/globals.css', root), 'utf8'),
  ]);

  assert.match(drift, /variant === 'stars'/);
  assert.match(drift, /ref=\{videoRef\}/);
  assert.match(drift, /mee-about-stars-drift-media/);
  assert.match(drift, /mee-about-stars-drift-overlay/);
  assert.match(drift, /portfolio-hero\.mp4/);
  // video 标签不使用 loop 属性（素材首尾非无缝，硬切会跳变）。
  assert.doesNotMatch(drift, /<video[^>]*\bloop\b/);
  assert.match(drift, /preload="auto"/);
  assert.match(drift, /FRAME_MS/);
  assert.match(drift, /reverseTarget/);
  assert.match(drift, /video\.currentTime = reverseTarget/);
  assert.match(drift, /reverse = true;\s*video\.pause\(\)/);

  assert.match(
    styles,
    /\.mee-about-stars-drift\s*\{[^}]*mask-image:\s*linear-gradient/s
  );
  assert.match(
    styles,
    /\.mee-about-stars-drift-media\s*\{[^}]*object-fit:\s*cover/s
  );
  assert.match(
    styles,
    /\.mee-about-stars-drift-overlay\s*\{[^}]*rgba\(9, 6, 14/s
  );
  assert.match(styles, /hero-stars\.jpg/);
});

test('shared cloud hero preserves reveal motion and responsive safeguards', async () => {
  const styles = await readFile(
    new URL('src/styles/globals.css', root),
    'utf8'
  );

  assert.match(styles, /\.mee-about-hero\s*\{[^}]*min-height:\s*100svh/s);
  assert.match(styles, /@keyframes mee-about-hero-title-reveal/);
  assert.match(styles, /@keyframes mee-about-hero-support-reveal/);
  assert.match(styles, /@keyframes mee-about-cloud-drift/);
  assert.match(styles, /@keyframes mee-about-drift-x/);
  assert.match(styles, /\.mee-about-ocean-drift\s*\{[^}]*mee-about-drift-x/s);
  assert.doesNotMatch(styles, /mee-about-stars-flow/);
  assert.match(
    styles,
    /prefers-reduced-motion:\s*reduce[\s\S]*\.mee-about-stars-drift-media[\s\S]*display:\s*none/
  );
});
