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

test('homepage mounts exactly one globally fixed WebGL orb background', async () => {
  const [landing, hero] = await Promise.all([
    read('src/blocks/staraigc/landing.tsx'),
    read('src/blocks/staraigc/navigation-hero.tsx'),
  ]);
  assert.match(landing, /<OrbBackground\s+position=["']fixed["']/);
  assert.equal((landing.match(/<OrbBackground\b/g) ?? []).length, 1);
  assert.doesNotMatch(hero, /<OrbBackground\b/);
  assert.match(hero, /relative z-10/);
});

test('production CSS keeps the standard orb backdrop blur declaration', async () => {
  const styles = await read('src/styles/globals.css');

  assert.match(
    styles,
    /\.orb-background__blur\s*\{[^}]*-webkit-backdrop-filter:\s*blur\(var\(--orb-blur-strength, 32px\)\);[^}]*\n\s*backdrop-filter:\s*blur\(var\(--orb-blur-strength, 32px\)\);/s
  );
});

test('homepage hero highlight uses the reference animated amber-purple gradient', async () => {
  const [hero, styles] = await Promise.all([
    read('src/blocks/staraigc/navigation-hero.tsx'),
    read('src/styles/globals.css'),
  ]);

  assert.equal((hero.match(/staraigc-hero-gradient/g) ?? []).length, 2);
  assert.doesNotMatch(hero, /WebkitTextStroke/);
  assert.match(
    styles,
    /\.staraigc-hero-gradient\s*\{[^}]*linear-gradient\(90deg,\s*#f59e0b,\s*#6366f1,\s*#f59e0b\)[^}]*background-size:\s*200%[^}]*animation:\s*staraigc-gradient-flow 5s linear infinite[^}]*background-clip:\s*text[^}]*-webkit-text-fill-color:\s*transparent/s
  );
});

test('desktop consultation action reuses the homepage consultation effect', async () => {
  const [hero, styles] = await Promise.all([
    read('src/blocks/staraigc/navigation-hero.tsx'),
    read('src/styles/globals.css'),
  ]);

  assert.match(
    hero,
    /className="staraigc-gradient-button staraigc-nav-consultation[^"']*"/
  );
  assert.match(
    styles,
    /\.staraigc-gradient-button\.staraigc-nav-consultation\s*\{[^}]*padding:/s
  );
  assert.doesNotMatch(styles, /\.staraigc-nav-consultation::(?:before|after)/);
  assert.doesNotMatch(styles, /\.staraigc-nav-consultation:hover\s*\{/);
});

test('landing content is layered above its fixed background', async () => {
  const landing = await read('src/blocks/staraigc/landing.tsx');

  assert.match(landing, /staraigc-page[^"']*\bisolate\b/);
  assert.match(landing, /<main\s+className=["']relative z-10["']>/);
});

test('homepage presents the approved company positioning and four core businesses', async () => {
  const [route, content, sections] = await Promise.all([
    read('src/routes/index.tsx'),
    read('src/blocks/staraigc/content.ts'),
    read('src/blocks/staraigc/company-sections.tsx'),
  ]);

  for (const label of ['首页', '关于', 'TV', 'AIGC学院', '联系我们']) {
    assert.match(content, new RegExp(label));
  }

  for (const phrase of [
    '立足南京',
    '专注于 AI 应用落地',
    '机构化的专业思维',
    '可执行、可见效',
  ]) {
    assert.match(content, new RegExp(phrase));
  }

  for (const business of [
    '企业 AI 工作流',
    '企业商业化影像',
    '企业 AI 技能培训',
    'AI 知识学院',
  ]) {
    assert.match(content, new RegExp(business));
  }

  assert.match(sections, /export function CompanyPositioning/);
  assert.match(sections, /export function CoreBusinessSection/);
  assert.match(sections, /export function StrengthSection/);
  assert.match(sections, /export function FeaturedCasesSection/);
  assert.match(route, /浮光AIGC｜企业 AI 应用落地/);
  assert.match(content, /\/contact/);
});

test('homepage assembly is company-first and excludes course-landing sections', async () => {
  const landing = await read('src/blocks/staraigc/landing.tsx');
  const orderedSections = [
    '<StarHero',
    '<StarEcosystemMarquee',
    '<CompanyPositioning',
    '<CoreBusinessSection',
    '<StrengthSection',
    '<FeaturedCasesSection',
    '<StarFAQ',
    '<ContactCTA',
    '<StarAIGCFooter',
  ];

  let cursor = -1;
  for (const section of orderedSections) {
    const next = landing.indexOf(section);
    assert.ok(next > cursor, `${section} must follow the previous section`);
    cursor = next;
  }

  assert.doesNotMatch(
    landing,
    /StarCourseFamilies|StarLearningPaths|StarAcademyResources|CoursePlans|TrainingFAQ/
  );
});

test('homepage FAQ adapts the reference support flow to StarAIGC services', async () => {
  const [landing, content, faq, styles] = await Promise.all([
    read('src/blocks/staraigc/landing.tsx'),
    read('src/blocks/staraigc/content.ts'),
    read('src/blocks/staraigc/faq.tsx'),
    read('src/styles/globals.css'),
  ]);

  assert.match(landing, /<StarFAQ\s*\/>/);
  assert.match(faq, /Accordion/);
  assert.match(faq, /faqContent\.items\.map/);
  assert.match(
    styles,
    /\.staraigc-faq-item \[data-slot='accordion-content'\]\[data-open\][^{]*\{[^}]*animation:\s*none\s*!important[^}]*height:\s*var\(--accordion-panel-height\)/s
  );

  for (const phrase of [
    '项目资料与业务数据如何处理',
    '合作方案可以随时调整吗',
    '不懂 AI 或编程也能合作吗',
    '如何开始一次 AI 落地合作',
  ]) {
    assert.match(content, new RegExp(phrase));
  }
});

test('homepage FAQ heading scrolls with the question list instead of sticking', async () => {
  const faq = await read('src/blocks/staraigc/faq.tsx');

  assert.doesNotMatch(faq, /\blg:sticky\b/);
  assert.doesNotMatch(faq, /\blg:top-32\b/);
  assert.doesNotMatch(faq, /\blg:self-start\b/);
});

test('strength section omits itself when no verified metrics are configured', async () => {
  const [content, sections] = await Promise.all([
    read('src/blocks/staraigc/content.ts'),
    read('src/blocks/staraigc/company-sections.tsx'),
  ]);

  assert.match(content, /export const strengthMetrics[^=]*= \[\]/);
  assert.match(sections, /if \(strengthMetrics\.length === 0\) return null/);
  assert.doesNotMatch(content, /4k\+|91\+|42\+|24\+/);
});

test('company principles end without a trailing rule below result validation', async () => {
  const sections = await read('src/blocks/staraigc/company-sections.tsx');

  assert.match(sections, /divide-y divide-white\/10 border-t border-white\/10/);
  assert.doesNotMatch(
    sections,
    /divide-y divide-white\/10 border-y border-white\/10/
  );
});
