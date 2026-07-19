import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const root = new URL('../', import.meta.url);
const read = (path: string) => readFile(new URL(path, root), 'utf8');

test('courses page consumes the frozen paginated list contract', async () => {
  const courses = await read('src/routes/admin/courses.tsx');

  assert.match(courses, /apiGet<PageResult<AdminCourse>>/);
  assert.match(courses, /pageQuery\('\/api\/admin\/courses'/);
  assert.match(courses, /queryKey: \['admin-courses', page\]/);
  assert.match(courses, /access_policy/);
  assert.match(courses, /access_days/);
  assert.match(courses, /is_published/);
  assert.match(courses, /sort_order/);
  assert.match(courses, /<DataTable/);
  assert.match(courses, /loading=\{listQuery\.isFetching\}/);
  assert.match(courses, /error=\{listQuery\.error\}/);
  assert.match(courses, /onRefresh=\{\(\) => listQuery\.refetch\(\)\}/);
  assert.doesNotMatch(courses, /debouncedSearch|onSearchChange/);
  assert.doesNotMatch(courses, /AdminContractRoutePage/);
});

test('course detail consumes frozen fields and keeps structure editing contract-bound', async () => {
  const courses = await read('src/routes/admin/courses.tsx');
  const detail = await read('src/routes/admin/courses/$courseId.tsx');

  assert.match(courses, /Link/);
  assert.match(courses, /\/admin\/courses\/\$\{/);
  assert.match(detail, /createFileRoute\('\/admin\/courses\/\$courseId'\)/);
  assert.match(detail, /apiGet<AdminCourse>/);
  assert.match(detail, /queryKey: \['admin-course', courseId\]/);
  for (const field of [
    'content_html',
    'cover_asset_id',
    'access_policy',
    'access_days',
    'is_published',
    'sort_order',
  ]) {
    assert.match(detail, new RegExp(field));
  }
  assert.match(detail, /AdminContractState/);
  assert.match(detail, /AdminContractWorkflowState/);
  for (const operation of [
    '章节与小节',
    '视频与作业',
    '教师绑定',
    '发布前校验',
  ]) {
    assert.match(detail, new RegExp(operation));
  }
  assert.match(detail, /章节、小节、视频、作业引用、教师绑定/);
  assert.match(detail, /retrying=\{query\.isFetching\}/);
  assert.doesNotMatch(detail, /apiPost|apiPut|apiPatch|apiDelete/);
});
