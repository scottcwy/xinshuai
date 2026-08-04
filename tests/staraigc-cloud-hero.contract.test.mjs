import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const root = new URL('../', import.meta.url);
const read = (relativePath) => readFile(new URL(relativePath, root), 'utf8');

test('about, TV, and academy share one hero with themed drift variants', async () => {
  const [hero, drift, about, portfolio, academy] = await Promise.all([
    read('src/components/staraigc/cloud-hero.tsx'),
    read('src/components/visuals/cloud-drift.tsx'),
    read('src/blocks/staraigc/about-page.tsx'),
    read('src/blocks/staraigc/portfolio-page.tsx'),
    read('src/blocks/staraigc/academy-page.tsx'),
  ]);

  assert.match(hero, /<CloudDrift variant=\{variant\} \/>/);
  assert.match(hero, /variant\?: DriftVariant/);
  assert.match(hero, /mee-about-hero-title-reveal/);
  assert.match(hero, /mee-about-hero-support-reveal/);
  assert.match(hero, /href=\{actionHref\}/);
  assert.match(hero, /aria-labelledby=\{titleId\}/);
  assert.match(
    drift,
    /export type DriftVariant = 'cloud' \| 'stars' \| 'ocean'/
  );

  assert.match(about, /<CloudHero/);
  assert.match(portfolio, /<CloudHero/);
  assert.match(academy, /<CloudHero/);
  assert.match(portfolio, /variant="stars"/);
  assert.match(academy, /variant="ocean"/);
  assert.doesNotMatch(about, /variant=/);
  assert.doesNotMatch(portfolio, /PortfolioIntro/);
});

test('TV and academy cloud heroes describe their own route purpose', async () => {
  const [portfolio, academy] = await Promise.all([
    read('src/blocks/staraigc/portfolio-page.tsx'),
    read('src/blocks/staraigc/academy-page.tsx'),
  ]);

  assert.match(portfolio, /AIGC \u5f71\u50cf \u00b7 \u5546\u4e1a\u8868\u8fbe/);
  assert.match(portfolio, /\u628a\u60f3\u8c61\u529b/);
  assert.match(
    portfolio,
    /\u53d8\u6210\u53ef\u4ea4\u4ed8\u7684\u5f71\u50cf\u3002/
  );
  assert.match(portfolio, /actionHref="\#portfolio-cases"/);
  assert.match(portfolio, /actionLabel="\u6d4f\u89c8\u7cbe\u9009\u6848\u4f8b"/);

  assert.match(
    academy,
    /\u9879\u76ee\u5b9e\u6218 \u00b7 \u7cfb\u7edf\u8fdb\u9636/
  );
  assert.match(academy, /\u628a AI \u5de5\u5177/);
  assert.match(academy, /\u7ec3\u6210\u521b\u4f5c\u80fd\u529b\u3002/);
  assert.match(academy, /actionHref="\#academy-courses"/);
  assert.match(academy, /contentId="academy-courses"/);
});

test('pages with a cloud lead keep a single primary heading', async () => {
  const shell = await read('src/components/staraigc/public-page-shell.tsx');

  assert.match(shell, /headingLevel=\{lead \? 2 : 1\}/);
  assert.match(shell, /const Heading = headingLevel === 2 \? 'h2' : 'h1'/);
  assert.match(shell, /<Heading className="staraigc-section-title mt-6">/);
});

test('TV and academy metadata match their rewritten route positioning', async () => {
  const [portfolioRoute, academyRoute] = await Promise.all([
    read('src/routes/portfolio/index.tsx'),
    read('src/routes/academy.tsx'),
  ]);

  assert.match(portfolioRoute, /策略、脚本、分镜到生成与后期/);
  assert.match(portfolioRoute, /AIGC 商业影像案例/);
  assert.match(academyRoute, /项目实战/);
  assert.match(academyRoute, /可复用的 AI 创作能力/);
});
