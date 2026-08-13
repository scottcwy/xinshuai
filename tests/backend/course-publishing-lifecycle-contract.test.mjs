import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const root = new URL('../../', import.meta.url);
const read = (path) => readFile(new URL(path, root), 'utf8');

test('published course writes target the draft while public reads use a snapshot', async () => {
  const [contentService, publicService] = await Promise.all([
    read('src/modules/courses/content-service.ts'),
    read('src/modules/courses/public-service.ts'),
  ]);
  assert.match(contentService, /advanceCourseDraft/);
  assert.doesNotMatch(contentService, /assertCourseEditable/);
  assert.match(publicService, /loadPublishedCourseSnapshot/);
});

test('course publish lifecycle stores immutable versions in every dialect', async () => {
  for (const dialect of ['postgres', 'mysql', 'sqlite']) {
    const schema = await read(`src/config/db/schema.${dialect}.ts`);
    assert.match(schema, /export const courseVersion = table\(/);
    assert.match(schema, /uq_course_version_no/);
    assert.match(schema, /snapshotJson/);
  }
});

test('course lifecycle exposes version history and explicit unpublish routes', async () => {
  const [versions, unpublish] = await Promise.all([
    read('src/routes/api/admin/courses/$courseId/versions.ts'),
    read('src/routes/api/admin/courses/$courseId/unpublish.ts'),
  ]);
  assert.match(versions, /requireCoursePermission/);
  assert.match(versions, /listCourseVersions/);
  assert.match(unpublish, /requireSafeMutationOrigin/);
  assert.match(unpublish, /unpublishCourse/);
});

test('every course content mutation advances the draft and writes audit', async () => {
  const [contentService, teacherService, lifecycleService] = await Promise.all([
    read('src/modules/courses/content-service.ts'),
    read('src/modules/courses/service.ts'),
    read('src/modules/courses/lifecycle-service.ts'),
  ]);
  const courseServices = `${contentService}\n${lifecycleService}`;
  assert.match(contentService, /advanceCourseDraft/);
  for (const action of [
    'course.update',
    'course.delete',
    'course.chapter.create',
    'course.lesson.create',
    'course.publish',
    'course.unpublish',
  ]) {
    assert.match(courseServices, new RegExp(`action: ['"]${action}['"]`));
  }
  assert.match(contentService, /publishCourseVersion/);
  assert.match(teacherService, /advanceCourseDraft/);
  assert.match(teacherService, /action: ['"]course\.teachers\.replace['"]/);
});

test('course publish overrides the 30s deadline and threads the request abort signal', async () => {
  const [apiClient, page, route, content] = await Promise.all([
    read('src/lib/api-client.ts'),
    read('src/routes/admin/courses/$courseId.tsx'),
    read('src/routes/api/admin/courses/$courseId/publish.ts'),
    read('src/modules/courses/content-service.ts'),
  ]);
  assert.match(apiClient, /timeoutMs\?: number/);
  assert.match(apiClient, /init\?\.timeoutMs \?\?/);
  const publishCall = page.slice(
    page.indexOf('publishMutation'),
    page.indexOf('unpublishMutation')
  );
  assert.match(publishCall, /timeoutMs: 120_000/);
  assert.match(route, /signal: request\.signal/);
  assert.match(content, /signal\?: AbortSignal/);
  assert.match(
    content,
    /reconcileCourseReadyVideoAssets\(input\.courseId, input\.signal\)/
  );
});

test('course admin UI exposes unpublish and keeps draft writes behind version checks', async () => {
  const page = await read('src/routes/admin/courses/$courseId.tsx');
  assert.match(page, /\/unpublish/);
  assert.match(page, /unpublishMutation\.isPending \? '下架中' :/);
  assert.match(page, /expectedDraftVersion/);
  assert.match(page, /canEditDraft/);
  assert.match(page, /const canEditDraft = canWrite/);
});
