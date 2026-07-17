import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const root = new URL('../', import.meta.url);

test('portfolio opens with a full-height reveal that scrolls into the case list', async () => {
  const [page, route, intro, shell, styles] = await Promise.all([
    readFile(new URL('src/blocks/staraigc/portfolio-page.tsx', root), 'utf8'),
    readFile(new URL('src/routes/portfolio/index.tsx', root), 'utf8'),
    readFile(
      new URL('src/components/staraigc/portfolio-intro.tsx', root),
      'utf8'
    ),
    readFile(
      new URL('src/components/staraigc/public-page-shell.tsx', root),
      'utf8'
    ),
    readFile(new URL('src/styles/globals.css', root), 'utf8'),
  ]);

  assert.match(page, /PortfolioIntro/);
  assert.match(page, /lead={<PortfolioIntro \/>}/);
  assert.match(page, /contentId="portfolio-cases"/);
  assert.match(page, /title="浮光TV"/);
  assert.doesNotMatch(page, /title="案例中心"/);
  assert.match(route, /'浮光TV｜浮光AIGC'/);
  assert.match(intro, /href="#portfolio-cases"/);
  assert.match(intro, /重新定义/);
  assert.match(intro, />数字</);
  assert.match(intro, />高度。</);
  assert.match(intro, /开始项目/);
  assert.doesNotMatch(intro, /OrbBackground/);
  assert.match(shell, /lead\?: ReactNode/);
  assert.match(shell, /id=\{contentId\}/);
  assert.match(shell, /{lead}/);
  assert.match(
    styles,
    /\.staraigc-portfolio-intro\s*\{[^}]*min-height:\s*100svh/s
  );
  assert.doesNotMatch(
    styles,
    /\.staraigc-portfolio-intro\s*\{[^}]*position:\s*fixed/s
  );
  assert.match(styles, /staraigc-portfolio-title-reveal/);
  assert.match(styles, /\/staraigc-portfolio-service-hero\.jpg/);
  assert.match(
    styles,
    /\.staraigc-portfolio-intro\s*\{[^}]*background-image:[^;]*url\('\/staraigc-portfolio-service-hero\.jpg'\)[^;]*;[^}]*background-position:\s*72% center[^;]*;[^}]*background-size:\s*cover/s
  );
  assert.doesNotMatch(
    styles,
    /\.staraigc-portfolio-intro__content\s*\{[^}]*grid-template-columns/s
  );
  assert.match(styles, /prefers-reduced-motion:\s*reduce/);
});

test('portfolio hero mirrors the reference reveal, gradient, and safe spacing', async () => {
  const [intro, styles] = await Promise.all([
    readFile(
      new URL('src/components/staraigc/portfolio-intro.tsx', root),
      'utf8'
    ),
    readFile(new URL('src/styles/globals.css', root), 'utf8'),
  ]);

  assert.match(intro, /staraigc-portfolio-intro__title-reveal/);
  assert.match(intro, /staraigc-portfolio-intro__brief-reveal/);
  assert.match(
    styles,
    /@keyframes staraigc-portfolio-title-reveal\s*\{[\s\S]*clip-path:\s*inset\(100% 0 0 0\)[\s\S]*translateY\(100px\)/
  );
  assert.match(
    styles,
    /\.staraigc-portfolio-intro__title-reveal\s*\{[^}]*animation:[^;]*1\.5s[^;]*cubic-bezier\(0\.19, 1, 0\.22, 1\)/s
  );
  assert.match(
    styles,
    /\.staraigc-portfolio-intro__brief-reveal\s*\{[^}]*animation:[^;]*1\.2s[^;]*ease[^;]*both/s
  );
  assert.match(
    styles,
    /\.staraigc-portfolio-intro h1 span\s*\{[^}]*linear-gradient\(90deg, #f59e0b, #6366f1, #f59e0b\)[^}]*background-size:\s*200% auto/s
  );
  assert.match(
    styles,
    /\.staraigc-portfolio-intro__copy\s*\{[^}]*padding-bottom:\s*clamp\(7rem,/s
  );
  assert.match(
    styles,
    /\.staraigc-portfolio-intro__copy\s*\{[^}]*padding-left:\s*9vw/s
  );
  assert.match(
    styles,
    /\.staraigc-portfolio-intro\s*\{[^}]*background-position:\s*72% center/s
  );
  assert.match(
    styles,
    /\.staraigc-portfolio-intro h1\s*\{[^}]*display:\s*grid[^}]*line-height:\s*1\.02/s
  );
  assert.match(
    styles,
    /\.staraigc-portfolio-intro h1 span\s*\{[^}]*width:\s*100%[^}]*white-space:\s*nowrap/s
  );
  assert.match(
    styles,
    /@keyframes staraigc-portfolio-title-reveal\s*\{[\s\S]*clip-path:\s*inset\(-0\.12em\)/
  );
});
