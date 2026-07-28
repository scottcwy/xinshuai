import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const root = new URL('../../', import.meta.url);
const read = (path) => readFile(new URL(path, root), 'utf8');

test('course lifecycle schema is consistent across all database dialects', async () => {
  for (const dialect of ['postgres', 'mysql', 'sqlite']) {
    const schema = await read(`src/config/db/schema.${dialect}.ts`);

    assert.match(schema, /draftVersion:.*['"]draft_version['"]/s);
    assert.match(schema, /publishedVersionId:.*['"]published_version_id['"]/s);
    assert.match(schema, /publishedAt:.*['"]published_at['"]/s);
    assert.match(schema, /export const courseVersion = table\(/);
    assert.match(schema, /snapshotJson:.*['"]snapshot_json['"]/s);
    assert.match(schema, /uq_course_version_no/);
    assert.match(schema, /idx_course_version_created/);
  }
});

test('course lifecycle has a tracked forward migration and rollback artifact', async () => {
  const [migration, rollback] = await Promise.all([
    read('drizzle/0014_course_publish_runtime.sql'),
    read('drizzle/rollback/0014_course_publish_runtime.sql'),
  ]);

  assert.match(migration, /ALTER TABLE "course_version" ADD COLUMN/);
  assert.match(
    migration,
    /ADD COLUMN "draft_version" integer DEFAULT 0 NOT NULL/
  );
  assert.match(migration, /ADD COLUMN "published_version_id" text/);
  assert.match(migration, /ADD COLUMN "published_at" timestamp/);
  assert.match(migration, /FOREIGN KEY \("published_version_id"\)/);
  assert.doesNotMatch(rollback, /DROP TABLE "course_version"/);
  assert.match(rollback, /DROP COLUMN "draft_version"/);
});

test('course version runtime repair migration is idempotent and backfills snapshots', async () => {
  const migration = await read(
    'drizzle/0015_repair_course_version_runtime.sql'
  );

  assert.match(migration, /ADD COLUMN IF NOT EXISTS "draft_version" integer/);
  assert.match(migration, /ADD COLUMN IF NOT EXISTS "title" text/);
  assert.match(migration, /"snapshot_json"->>'title'/);
  assert.match(migration, /ALTER COLUMN "sort_order" SET NOT NULL/);
});

test('course lifecycle service owns immutable snapshots and optimistic draft writes', async () => {
  const service = await read('src/modules/courses/lifecycle-service.ts');

  assert.match(service, /export async function loadPublishedCourseSnapshot/);
  assert.match(service, /export async function advanceCourseDraft/);
  assert.match(service, /eq\(course\.draftVersion, expectedDraftVersion\)/);
  assert.match(service, /VERSION_CONFLICT/);
  assert.match(service, /courseVersion/);
  assert.match(service, /snapshotJson/);
  assert.match(service, /auditLog/);
  assert.match(service, /course\.publish/);
  assert.match(service, /course\.unpublish/);
});

test('course mutation routes require draft versions and actor audit context', async () => {
  const routes = await Promise.all([
    read('src/routes/api/admin/courses/$courseId.ts'),
    read('src/routes/api/admin/courses/$courseId/publish.ts'),
    read('src/routes/api/admin/courses/$courseId/unpublish.ts'),
    read('src/routes/api/admin/courses/$courseId/chapters.ts'),
    read('src/routes/api/admin/chapters/$chapterId/lessons.ts'),
    read('src/routes/api/admin/courses/$courseId/teachers.ts'),
  ]);

  for (const route of routes) {
    assert.match(route, /expectedDraftVersion/);
    assert.match(route, /current\.user\.id|actorId/);
  }
  assert.match(routes[2], /unpublishCourse/);
});

test('course writes and audit records share the business transaction', async () => {
  const [contentService, teacherService] = await Promise.all([
    read('src/modules/courses/content-service.ts'),
    read('src/modules/courses/service.ts'),
  ]);

  for (const operation of [
    'updateCourse',
    'softDeleteCourse',
    'createChapter',
    'updateChapter',
    'softDeleteChapter',
    'createLesson',
    'updateLesson',
    'softDeleteLesson',
  ]) {
    assert.match(
      contentService,
      new RegExp(`function ${operation}[\\s\\S]*advanceCourseDraft`)
    );
  }
  assert.match(
    teacherService,
    /replaceCourseTeachers[\s\S]*advanceCourseDraft/
  );
});

test('chapter and lesson detail routes support optimistic update and soft delete', async () => {
  const [chapterRoute, lessonRoute] = await Promise.all([
    read('src/routes/api/admin/chapters/$chapterId.ts'),
    read('src/routes/api/admin/lessons/$lessonId.ts'),
  ]);

  for (const route of [chapterRoute, lessonRoute]) {
    assert.match(route, /handlers:\s*\{\s*PATCH,\s*DELETE\s*\}/);
    assert.match(route, /expectedDraftVersion/);
    assert.match(route, /requireSafeMutationOrigin/);
    assert.match(route, /current\.user\.id/);
  }
  assert.match(chapterRoute, /requireChapterPermission/);
  assert.match(lessonRoute, /requireLessonPermission/);
  assert.match(chapterRoute, /updateChapter/);
  assert.match(chapterRoute, /softDeleteChapter/);
  assert.match(lessonRoute, /updateLesson/);
  assert.match(lessonRoute, /softDeleteLesson/);
});

test('public and learner reads resolve the immutable published snapshot', async () => {
  const consumers = await Promise.all([
    read('src/modules/courses/public-service.ts'),
    read('src/modules/learning/service.ts'),
    read('src/modules/media/playback-service.ts'),
    read('src/modules/submissions/service.ts'),
  ]);

  for (const source of consumers) {
    assert.match(source, /loadPublishedCourseSnapshot|findPublishedLesson/);
  }
  assert.doesNotMatch(
    consumers[0],
    /eq\(course\.isPublished, true\)[\s\S]*from\(chapter\)/
  );
});

test('course snapshot lifecycle errors have explicit HTTP contracts', async () => {
  const responses = await read('src/lib/resp.ts');

  assert.match(responses, /ASSIGNMENT_NOT_PUBLISHED:\s*409/);
  assert.match(responses, /COURSE_SNAPSHOT_INVALID:\s*500/);
});
