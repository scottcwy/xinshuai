import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const root = new URL('../', import.meta.url);
const read = (path: string) => readFile(new URL(path, root), 'utf8');

test('academy catalog consumes published courses and stays on the official site', async () => {
  const [catalog, detail, route] = await Promise.all([
    read('src/blocks/staraigc/academy-page.tsx'),
    read('src/blocks/staraigc/academy-course-page.tsx'),
    read('src/routes/academy/$courseId.tsx'),
  ]);

  assert.match(catalog, /useQuery/);
  assert.match(catalog, /\/api\/public\/courses\?page=/);
  assert.match(catalog, /PageResult<PublicAcademyCourse>/);
  assert.match(catalog, /AcademyCatalogState/);
  assert.match(catalog, /\/academy\/\$\{course\.id\}/);
  assert.doesNotMatch(catalog, /academyCourses/);
  assert.doesNotMatch(catalog, /academy\.staraigc\.cn/);
  assert.doesNotMatch(catalog, /target="_blank"/);

  assert.match(detail, /\/api\/public\/courses\/\$\{courseId\}/);
  assert.match(detail, /course\.chapters/);
  assert.match(detail, /chapter\.lessons/);
  assert.match(detail, /\/learn/);
  assert.match(route, /createFileRoute\('\/academy\/\$courseId'\)/);
});
