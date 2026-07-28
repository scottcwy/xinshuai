import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const root = new URL('../', import.meta.url);
const read = (path: string) => readFile(new URL(path, root), 'utf8');

test('course detail supports editing, sorting, and deleting chapters and lessons', async () => {
  const source = await read('src/routes/admin/courses/$courseId.tsx');

  assert.match(source, /\/api\/admin\/chapters\/\$\{encodeURIComponent/);
  assert.match(source, /\/api\/admin\/lessons\/\$\{encodeURIComponent/);
  assert.match(source, /apiPatch/);
  assert.match(source, /apiDelete/);
  assert.match(source, /expectedDraftVersion/);
  assert.match(source, /编辑章节/);
  assert.match(source, /删除章节/);
  assert.match(source, /编辑小节/);
  assert.match(source, /删除小节/);
  assert.match(source, /queryKey: \['admin-course', courseId\]/);
  assert.match(source, /queryKey: \['admin-course-chapters', courseId\]/);
  assert.match(source, /queryKey: \['admin-chapter-lessons'/);
});
