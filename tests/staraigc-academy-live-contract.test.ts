import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const root = new URL('../', import.meta.url);
const read = (path: string) => readFile(new URL(path, root), 'utf8');

test('academy catalog consumes published courses and enters the learner route', async () => {
  const catalog = await read('src/blocks/staraigc/academy-page.tsx');

  assert.match(catalog, /useQuery/);
  assert.match(catalog, /\/api\/public\/courses\?page=/);
  assert.match(catalog, /PageResult<PublicAcademyCourse>/);
  assert.match(catalog, /AcademyCatalogState/);
  assert.match(catalog, /\/learn\/courses\/\$\{course\.id\}/);
  assert.doesNotMatch(catalog, /\/academy\/\$\{course\.id\}/);
  assert.doesNotMatch(catalog, /academyCourses/);
  assert.doesNotMatch(catalog, /academy\.staraigc\.cn/);
  assert.doesNotMatch(catalog, /target="_blank"/);
});

test('academy mounts the newest three AI hot posts', async () => {
  const [catalog, board, hook] = await Promise.all([
    read('src/blocks/staraigc/academy-page.tsx'),
    read('src/blocks/staraigc/ai-news-board.tsx'),
    read('src/hooks/use-latest-ai-hot-posts.ts'),
  ]);

  assert.match(hook, /\/api\/public\/ai-hot-posts/);
  assert.match(board, /useLatestAiHotPosts/);
  assert.match(board, /posts\.map/);
  assert.match(board, /post\.url/);

  const newsIndex = catalog.indexOf('<AiNewsBoard />');
  const introIndex = catalog.indexOf(
    '<div className="staraigc-academy-intro">'
  );
  assert.ok(newsIndex >= 0 && newsIndex < introIndex);
});
