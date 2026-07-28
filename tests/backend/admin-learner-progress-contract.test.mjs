import assert from 'node:assert/strict';
import { access, readFile } from 'node:fs/promises';
import test from 'node:test';

const root = new URL('../../', import.meta.url);
const read = (path) => readFile(new URL(path, root), 'utf8');

test('admin learner progress is course-scoped, paginated, and snapshot-based', async () => {
  await access(new URL('src/modules/progress/admin-service.ts', root));
  await access(new URL('src/routes/api/admin/learner-progress.ts', root));

  const [service, route, api] = await Promise.all([
    read('src/modules/progress/admin-service.ts'),
    read('src/routes/api/admin/learner-progress.ts'),
    read('docs/backend/API.md'),
  ]);

  assert.match(route, /requireCoursePermission\(/);
  assert.match(route, /requireActiveSessionUser\(request\)/);
  assert.ok(
    route.indexOf('requireActiveSessionUser(request)') <
      route.indexOf('parseAdminProgressFilters(searchParams)'),
    'authentication must run before business filter validation'
  );
  assert.match(route, /'progress\.read'/);
  assert.match(route, /parsePageParams/);
  assert.match(route, /courseId/);
  assert.match(route, /parseAdminProgressFilters/);
  assert.match(route, /\.\.\.filters/);

  for (const fact of [
    'courseAccessGrant',
    'courseVersion',
    'lessonProgress',
    'videoProgress',
    'submission',
    'submissionReview',
  ]) {
    assert.match(service, new RegExp(`\\b${fact}\\b`));
  }

  assert.match(service, /snapshotJson/);
  assert.match(service, /publishedVersionId/);
  assert.match(service, /requiredLessonIds/);
  assert.match(service, /publishedAssignmentIds/);
  assert.match(service, /limit\(input\.pageSize\)/);
  assert.match(service, /offset\(\(input\.page - 1\) \* input\.pageSize\)/);
  assert.match(service, /lastActivityAt/);
  assert.match(service, /asc\(user\.id\)/);
  assert.doesNotMatch(service, /insert\(|update\(|delete\(/);

  assert.match(api, /GET \/api\/admin\/learner-progress/);
  assert.match(api, /courseId.*必填/s);
  assert.match(api, /not_started/);
  assert.match(api, /review_pending/);
  assert.match(api, /已发布快照/);
});

test('admin learner progress serializes timestamps used by raw SQL', async () => {
  const { progressQueryTimestamp } =
    await import('../../src/modules/progress/admin-service.ts');

  const timestamp = progressQueryTimestamp(
    new Date('2026-07-28T09:00:00.000Z')
  );

  assert.equal(typeof timestamp, 'string');
  assert.equal(timestamp, '2026-07-28T09:00:00.000Z');
});

test('admin learner progress does not expose internal query errors', async () => {
  const route = await read('src/routes/api/admin/learner-progress.ts');

  assert.match(
    route,
    /if \(code === 'INTERNAL_ERROR'\) return respErr\(code\)/
  );
});
