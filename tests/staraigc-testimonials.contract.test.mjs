import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const root = new URL('../', import.meta.url);
const read = (path) => readFile(new URL(path, root), 'utf8');

test('landing mounts the customer feedback section between cases and FAQ', async () => {
  const source = await read('src/blocks/staraigc/landing.tsx');

  assert.match(source, /CustomerFeedbackSection/);
  assert.match(
    source,
    /<FeaturedCasesSection section=\{home\.data\.featuredCases\}\s*\/>[\s\S]*<CustomerFeedbackSection content=\{home\.data\.feedback\}\s*\/>[\s\S]*<StarFAQ content=\{home\.data\.faq\}\s*\/>/
  );
});

test('customer feedback renders admin-managed quotes with one featured card', async () => {
  const source = await read('src/blocks/staraigc/customer-feedback.tsx');

  assert.match(source, /aria-labelledby="customer-feedback-title"/);
  assert.match(source, /5 星评价/);
  // 文案全部来自发布的 home-content 配置，不再硬编码。
  assert.match(source, /PublicHomeContent\['feedback'\]/);
  assert.match(source, /const \[featured, \.\.\.supporting\] = content\.items/);
  assert.match(source, /supporting\.map/);
  assert.doesNotMatch(source, /合作反馈|真实回声|销售运营项目/);
  assert.equal((source.match(/<blockquote/g) ?? []).length, 2);
  assert.doesNotMatch(source, /<img\b/);
});

test('customer feedback motion respects reduced-motion preferences', async () => {
  const styles = await read('src/styles/globals.css');

  assert.match(styles, /\.staraigc-feedback-card/);
  assert.match(
    styles,
    /@media \(prefers-reduced-motion: reduce\)[\s\S]*\.staraigc-feedback-card/
  );
});
