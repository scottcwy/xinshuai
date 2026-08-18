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
  assert.match(service, /AT TIME ZONE 'UTC'/);
  assert.match(service, /courseWatchPercent/);
  assert.match(service, /asc\(user\.id\)/);
  assert.doesNotMatch(service, /insert\(|update\(|delete\(/);

  assert.match(api, /GET \/api\/admin\/learner-progress/);
  assert.match(api, /courseWatchPercent/);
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

test('admin learner lesson progress route is course-scoped, read-only, and paginated', async () => {
  await access(
    new URL('src/routes/api/admin/learner-progress/$userId.ts', root)
  );

  const [route, service, policy, api] = await Promise.all([
    read('src/routes/api/admin/learner-progress/$userId.ts'),
    read('src/modules/progress/admin-service.ts'),
    read('src/modules/progress/policy.ts'),
    read('docs/backend/API.md'),
  ]);
  assert.match(api, /GET \/api\/admin\/learner-progress\/:userId/);
  assert.match(api, /watchPercent/);
  assert.match(api, /chapterId/);

  assert.match(route, /requireActiveSessionUser\(request\)/);
  assert.match(route, /requireCoursePermission\(/);
  assert.match(route, /'progress\.read'/);
  assert.match(route, /parseAdminLearnerLessonProgressParams/);
  assert.match(route, /parsePageParams/);
  assert.match(route, /params\.userId/);
  assert.match(route, /Cache-Control.*no-store/);
  assert.match(route, /respPage\(/);

  assert.match(service, /listAdminLearnerLessonProgress/);
  assert.match(service, /inArray\(lesson\.id, facts\.publishedLessonIds\)/);
  assert.match(service, /leftJoin\(/);
  assert.match(
    service,
    /orderBy\(asc\(chapter\.sortOrder\), asc\(lesson\.sortOrder\), asc\(lesson\.id\)\)/
  );
  assert.match(service, /limit\(input\.pageSize\)/);
  assert.match(service, /offset\(\(input\.page - 1\) \* input\.pageSize\)/);
  assert.match(service, /watchPercent/);
  assert.match(service, /chapterTitle/);
  assert.match(service, /videoUpdatedAt/);
  assert.match(service, /progressError\('NOT_FOUND'/);
  assert.doesNotMatch(service, /insert\(|update\(|delete\(/);

  assert.match(policy, /parseAdminLearnerLessonProgressParams/);
  assert.match(policy, /courseId 必填且长度不能超过 191/);
});

test('admin learner lesson progress watchPercent follows the frozen formula', async () => {
  const { lessonProgressDetailItem } =
    await import('../../src/modules/progress/admin-service.ts');

  const base = {
    lessonId: 'lesson-1',
    title: '小节',
    isRequired: true,
    completed: null,
    completedAt: null,
    positionSeconds: null,
    durationSeconds: null,
    lastActivityAt: null,
    videoUpdatedAt: null,
    chapterId: 'chapter-1',
    chapterTitle: '章节',
  };

  const percent = (positionSeconds, durationSeconds) =>
    lessonProgressDetailItem({
      ...base,
      positionSeconds,
      durationSeconds,
    }).watchPercent;

  assert.equal(percent(50, 100), 50);
  assert.equal(percent(150, 200), 75);
  assert.equal(percent(0, 300), 0);
  // 上报层拦截 positionSeconds > durationSeconds；公式仍按 spec 封顶 100。
  assert.equal(percent(150, 100), 100);
  // 时长未知（0 / null）→ null，UI 显示「0 秒 / 未知%」。
  assert.equal(percent(0, null), null);
  assert.equal(percent(0, 0), null);
});

test('admin learner lesson progress returns all published lessons including unwatched', async () => {
  const { lessonProgressDetailItem } =
    await import('../../src/modules/progress/admin-service.ts');

  const base = {
    lessonId: 'lesson-1',
    title: '未观看小节',
    isRequired: true,
    completed: null,
    completedAt: null,
    positionSeconds: null,
    durationSeconds: 300,
    lastActivityAt: null,
    videoUpdatedAt: null,
    chapterId: 'chapter-1',
    chapterTitle: '章节',
  };

  const item = lessonProgressDetailItem(base);
  assert.equal(item.completed, false);
  assert.equal(item.positionSeconds, 0);
  assert.equal(item.watchPercent, 0);
  assert.equal(item.lastActivityAt, null);
});
