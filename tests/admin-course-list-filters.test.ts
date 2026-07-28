import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

import { parseAdminCourseListFilters } from '../src/modules/courses/list-policy';

const root = new URL('../', import.meta.url);
const read = (path: string) => readFile(new URL(path, root), 'utf8');

test('course list filters parse bounded supported values', () => {
  assert.deepEqual(
    parseAdminCourseListFilters(
      new URLSearchParams({
        search: '  AI 入门  ',
        accessPolicy: 'restricted',
        isPublished: 'false',
      })
    ),
    {
      search: 'AI 入门',
      accessPolicy: 'restricted',
      isPublished: false,
    }
  );

  assert.deepEqual(parseAdminCourseListFilters(new URLSearchParams()), {
    search: undefined,
    accessPolicy: undefined,
    isPublished: undefined,
  });
});

test('course list filters reject invalid or unbounded values', () => {
  for (const params of [
    new URLSearchParams({ search: 'x'.repeat(101) }),
    new URLSearchParams({ accessPolicy: 'private' }),
    new URLSearchParams({ isPublished: 'yes' }),
  ]) {
    assert.throws(
      () => parseAdminCourseListFilters(params),
      (error: unknown) =>
        (error as { code?: unknown })?.code === 'VALIDATION_ERROR'
    );
  }
});

test('course list service applies filters inside both admin and teacher scopes', async () => {
  const service = await read('src/modules/courses/content-service.ts');

  assert.match(service, /type CourseListFilters/);
  assert.match(service, /like\(course\.title/);
  assert.match(service, /like\(course\.category/);
  assert.match(service, /eq\(course\.accessPolicy, options\.accessPolicy\)/);
  assert.match(service, /eq\(course\.isPublished, options\.isPublished\)/);
  assert.match(service, /eq\(courseTeacher\.teacherUserId, userId\)/);
});

test('course list UI sends all filters and resets pagination when they change', async () => {
  const page = await read('src/routes/admin/courses/index.tsx');

  assert.match(
    page,
    /queryKey:\s*\[\s*'admin-courses',\s*page,\s*search,\s*accessPolicy,\s*isPublished/
  );
  assert.match(page, /params\.set\('search', search\)/);
  assert.match(page, /params\.set\('accessPolicy', accessPolicy\)/);
  assert.match(page, /params\.set\('isPublished', isPublished\)/);
  assert.match(page, /setPage\(1\)/);
  assert.match(page, /placeholder="搜索课程标题或分类"/);
  assert.match(page, /全部访问策略/);
  assert.match(page, /全部发布状态/);
});
