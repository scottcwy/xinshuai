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
    /<FeaturedCasesSection\s*\/>[\s\S]*<CustomerFeedbackSection\s*\/>[\s\S]*<StarFAQ content=\{home\.data\.faq\}\s*\/>/
  );
});

test('customer feedback uses one featured quote and three anonymous supporting quotes', async () => {
  const source = await read('src/blocks/staraigc/customer-feedback.tsx');

  assert.match(source, /aria-labelledby="customer-feedback-title"/);
  assert.match(source, /5 星评价/);
  assert.equal((source.match(/author:/g) ?? []).length, 5);
  assert.match(source, /supportingFeedback\.map/);
  assert.equal((source.match(/<blockquote/g) ?? []).length, 2);
  assert.equal((source.match(/（匿名）/g) ?? []).length, 4);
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
