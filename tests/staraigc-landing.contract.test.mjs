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

test('homepage places the live learning panel directly below the hero', async () => {
  const [landing, statusBlock] = await Promise.all([
    read('src/blocks/staraigc/landing.tsx'),
    read('src/blocks/staraigc/learning-status.tsx'),
  ]);

  assert.match(landing, /<LearningStatusSection\s*\/>/);
  assert.ok(
    landing.indexOf('<StarHero') < landing.indexOf('<LearningStatusSection'),
    'the live panel must follow the hero'
  );
  assert.ok(
    landing.indexOf('<LearningStatusSection') <
      landing.indexOf('<StarEcosystemMarquee'),
    'the live panel must precede the ecosystem marquee'
  );
  assert.match(statusBlock, /usePublicConfig\(\)/);
  assert.match(statusBlock, /learning_active_count/);
  assert.match(statusBlock, /learning_online_count/);
  assert.match(statusBlock, /<LearningStatusCard/);
  assert.doesNotMatch(statusBlock, /<Input|Component playground|预览数据/);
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

test('homepage hero reuses the shared cloud hero entrance choreography', async () => {
  const [hero, styles] = await Promise.all([
    read('src/blocks/staraigc/navigation-hero.tsx'),
    read('src/styles/globals.css'),
  ]);

  assert.match(
    hero,
    /className="[^"]*mee-about-hero-title-reveal[^"]*staraigc-hero-title[^"]*"/
  );
  assert.equal((hero.match(/mee-about-hero-support-reveal/g) ?? []).length, 2);
  assert.match(styles, /@keyframes mee-about-hero-title-reveal/);
  assert.match(styles, /@keyframes mee-about-hero-support-reveal/);
  assert.match(
    styles,
    /@media \(prefers-reduced-motion: reduce\)[\s\S]*\.mee-about-hero-title-reveal,[\s\S]*\.mee-about-hero-support-reveal\s*\{[^}]*animation:\s*none/s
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

test('core business cards render the reference-style pulsing corner circles', async () => {
  const [sections, styles] = await Promise.all([
    read('src/blocks/staraigc/company-sections.tsx'),
    read('src/styles/globals.css'),
  ]);

  assert.match(sections, /data-business-tone=\{business\.tone\}/);
  assert.match(
    sections,
    /<span\s+aria-hidden=["']true["']\s+className=["']staraigc-business-card__pulse["']\s*\/>/
  );
  const pulseRule = styles.match(
    /\.staraigc-business-card__pulse\s*\{([^}]*)\}/s
  )?.[1];
  assert.ok(pulseRule);
  assert.match(pulseRule, /width:\s*7\.5rem/);
  assert.match(pulseRule, /height:\s*7\.5rem/);
  assert.match(pulseRule, /right:\s*-1\.25rem/);
  assert.match(pulseRule, /bottom:\s*-1\.25rem/);
  assert.match(
    styles,
    /\.staraigc-business-card__pulse::after\s*\{[^}]*animation:\s*staraigc-business-card-pulse 2s ease-out infinite/s
  );
  const pulseKeyframes = styles.match(
    /@keyframes staraigc-business-card-pulse\s*\{([\s\S]*?)\n\}/
  )?.[1];
  assert.ok(pulseKeyframes);
  assert.match(pulseKeyframes, /transform:\s*scale\(3\)/);
  assert.match(pulseKeyframes, /opacity:\s*0/);
});

test('core business cards reproduce the reference hover lift and icon tilt', async () => {
  const [sections, styles] = await Promise.all([
    read('src/blocks/staraigc/company-sections.tsx'),
    read('src/styles/globals.css'),
  ]);

  assert.match(
    sections,
    /className=\{`staraigc-glass staraigc-business-card group/
  );
  assert.match(
    sections,
    /className=["']staraigc-business-card__icon flex size-12/
  );
  assert.match(
    styles,
    /\.staraigc-business-card\s*\{[^}]*transition:[^}]*transform 500ms ease-in-out/s
  );
  assert.match(
    styles,
    /\.staraigc-business-card__icon\s*\{[^}]*transition:[^}]*transform 500ms ease-in-out[^}]*background-color 500ms ease-in-out/s
  );
  assert.match(
    styles,
    /\.staraigc-business-card:hover\s*\{[^}]*transform:\s*translateY\(-8px\)/s
  );
  const hoveredIconRule = styles.match(
    /\.staraigc-business-card:hover \.staraigc-business-card__icon\s*\{([^}]*)\}/s
  )?.[1];
  assert.ok(hoveredIconRule);
  assert.match(hoveredIconRule, /transform:\s*rotate\(-10deg\)/);
  assert.match(
    hoveredIconRule,
    /background:\s*rgb\(var\(--staraigc-business-pulse\)\)/
  );
  assert.match(hoveredIconRule, /color:\s*#fff/);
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
  assert.match(faq, /function FAQReveal/);
  assert.match(faq, /filter:\s*'none'/);
  assert.match(faq, /ease:\s*\[0\.25, 0\.1, 0\.25, 1\]/);
  assert.match(faq, /duration=\{0\.8\}/);
  assert.match(
    faq,
    /faqContent\.items\.map[\s\S]*duration=\{1 \+ index \* 0\.2\}/
  );
  assert.match(faq, /new ResizeObserver/);
  assert.match(faq, /setPanelHeight\(node\.scrollHeight\)/);
  assert.match(faq, /height:\s*open \? panelHeight : 0/);
  assert.match(
    styles,
    /\.staraigc-faq-panel[^{]*\{[^}]*height:\s*0[^}]*transition:\s*height 350ms ease/s
  );
  assert.match(
    styles,
    /\.staraigc-faq-item\[data-open\] \.staraigc-faq-trigger[^{]*\{[^}]*color:\s*#6366f1/s
  );
  assert.match(faq, /aria-expanded=\{open\}/);
  assert.match(faq, /aria-controls=\{panelId\}/);
  assert.match(faq, /aria-hidden=\{!open\}/);
  assert.match(faq, /faqContent\.items\.map/);
  assert.doesNotMatch(faq, /@\/components\/motion\/reveal/);
  assert.doesNotMatch(faq, /@\/components\/ui\/accordion/);
  assert.match(
    styles,
    /\.staraigc-faq-gradient[^{]*\{[^}]*animation:\s*staraigc-gradient-flow 5s linear infinite/s
  );
  assert.match(
    styles,
    /@media \(prefers-reduced-motion: reduce\)[\s\S]*\.staraigc-faq-gradient[\s\S]*animation:\s*none/s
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
