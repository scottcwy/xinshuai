import assert from 'node:assert/strict';
import { access, readFile } from 'node:fs/promises';
import test from 'node:test';

import {
  assertCourseAccessPolicy,
  assertCoursePublishable,
  COURSE_ACCESS_POLICIES,
} from '../../src/modules/courses/content-policy.ts';

const root = new URL('../../', import.meta.url);
const read = (path) => readFile(new URL(path, root), 'utf8');

test('course access policy is a closed free/restricted set', () => {
  assert.deepEqual([...COURSE_ACCESS_POLICIES], ['free', 'restricted']);
  assert.doesNotThrow(() => assertCourseAccessPolicy('free'));
  assert.doesNotThrow(() => assertCourseAccessPolicy('restricted'));
  assert.throws(
    () => assertCourseAccessPolicy('public'),
    (error) => error.code === 'VALIDATION_ERROR'
  );
});

test('course publish validation blocks incomplete manual-review courses', () => {
  assert.doesNotThrow(() =>
    assertCoursePublishable({
      title: '课程标题',
      excerpt: '公开简介',
      accessPolicy: 'restricted',
      chapterCount: 1,
      lessonCount: 1,
      teacherCount: 1,
      requiresManualReview: true,
      allVideosReady: true,
    })
  );
  assert.throws(
    () =>
      assertCoursePublishable({
        title: '课程标题',
        excerpt: '公开简介',
        accessPolicy: 'free',
        chapterCount: 1,
        lessonCount: 1,
        teacherCount: 1,
        requiresManualReview: true,
        allVideosReady: true,
      }),
    (error) => error.code === 'FREE_COURSE_REVIEW_FORBIDDEN'
  );
  assert.throws(
    () =>
      assertCoursePublishable({
        title: '课程标题',
        excerpt: '公开简介',
        accessPolicy: 'restricted',
        chapterCount: 1,
        lessonCount: 1,
        teacherCount: 0,
        requiresManualReview: true,
        allVideosReady: true,
      }),
    (error) => error.code === 'TEACHER_REQUIRED'
  );
});

test('course publish requires every linked media asset to be ready', async () => {
  const policy = await import('../../src/modules/courses/content-policy.ts');
  assert.equal(typeof policy.areLinkedMediaAssetsReady, 'function');
  const areLinkedMediaAssetsReady = policy.areLinkedMediaAssetsReady;

  assert.equal(areLinkedMediaAssetsReady([], []), true);
  assert.equal(areLinkedMediaAssetsReady(['asset-1'], ['asset-1']), true);
  assert.equal(areLinkedMediaAssetsReady(['asset-1'], ['asset-2']), false);
  assert.equal(
    areLinkedMediaAssetsReady(['asset-1', 'asset-1'], ['asset-1']),
    true
  );
});

test('course publish verifies linked ready media assets against HLS storage', async () => {
  const service = await read('src/modules/courses/content-service.ts');
  assert.match(service, /mediaAsset/);
  assert.match(service, /areLinkedMediaAssetsReady/);
  assert.match(service, /eq\(mediaAsset\.status, ['"]ready['"]\)/);
  assert.match(service, /isNull\(mediaAsset\.deletedAt\)/);
  assert.match(service, /reconcileReadyVideoAsset/);
  assert.match(service, /isManagedHlsAssetKeySet/);
});

test('course lesson writes reject non-HLS ready video assets', async () => {
  const service = await read('src/modules/courses/content-service.ts');
  const createBody = service.slice(
    service.indexOf('export async function createLesson'),
    service.indexOf('export async function updateLesson')
  );
  const updateBody = service.slice(
    service.indexOf('export async function updateLesson'),
    service.indexOf('export async function softDeleteLesson')
  );

  assert.match(createBody, /assertCourseVideoAsset/);
  assert.match(updateBody, /assertCourseVideoAsset/);
});

test('course publish reconciles storage before opening its publishing transaction', async () => {
  const service = await read('src/modules/courses/content-service.ts');
  const publishBody = service.slice(
    service.indexOf('export async function publishCourse'),
    service.indexOf('export async function unpublishCourse')
  );
  const reconciliation = publishBody.indexOf(
    'await reconcileCourseReadyVideoAssets(input.courseId)'
  );
  const transaction = publishBody.indexOf('return db().transaction');

  assert.ok(reconciliation >= 0, 'course media must be reconciled');
  assert.ok(
    reconciliation < transaction,
    'storage reconciliation must not open a nested transaction while publishing'
  );
});

test('course structure schema contains stable chapter, lesson, and assignment entities', async () => {
  for (const dialect of ['postgres', 'mysql', 'sqlite']) {
    const schema = await read(`src/config/db/schema.${dialect}.ts`);
    assert.match(schema, /export const chapter = table\(/);
    assert.match(schema, /export const lesson = table\(/);
    assert.match(schema, /export const assignment = table\(/);
    assert.match(schema, /idx_chapter_course_sort/);
    assert.match(schema, /idx_lesson_chapter_sort/);
  }
});

test('course management routes expose structure and publish operations', async () => {
  const routes = await Promise.all([
    read('src/routes/api/admin/courses/index.ts'),
    read('src/routes/api/admin/courses/$courseId.ts'),
    read('src/routes/api/admin/courses/$courseId/publish.ts'),
    read('src/routes/api/admin/courses/$courseId/chapters.ts'),
    read('src/routes/api/admin/chapters/$chapterId/lessons.ts'),
  ]);
  assert.match(routes[0], /courses\.read/);
  assert.match(routes[1], /requireCoursePermission/);
  assert.match(routes[2], /publishCourse/);
  assert.match(routes[3], /courses\.write/);
  assert.match(routes[4], /courses\.write/);
});

test('unscoped assignment collection route is absent', async () => {
  await assert.rejects(
    access(new URL('src/routes/api/admin/assignments.ts', root)),
    (error) => error.code === 'ENOENT'
  );
  const service = await read('src/modules/courses/content-service.ts');
  assert.doesNotMatch(service, /export async function listAssignments\(/);
  assert.doesNotMatch(service, /export async function createAssignment\(/);
});
