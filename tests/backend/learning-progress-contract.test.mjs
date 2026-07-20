import assert from 'node:assert/strict';
import { access, readdir, readFile } from 'node:fs/promises';
import test from 'node:test';

const root = new URL('../../', import.meta.url);

const read = (path) => readFile(new URL(path, root), 'utf8');

async function exists(path) {
  try {
    await access(new URL(path, root));
    return true;
  } catch {
    return false;
  }
}

test('learning API contract freezes directory, progress payload, and access states', async () => {
  const api = await read('docs/backend/API.md');
  assert.match(api, /accessState.*available.*historical/s);
  assert.match(api, /positionSeconds/);
  assert.match(api, /durationSeconds/);
  assert.match(api, /completed=true.*false/s);
  assert.match(api, /PROGRESS_INVALID/);
  assert.match(api, /历史进度.*过期或撤销后仍可读/);
  assert.match(api, /不得返回永久 R2 URL、HLS 地址或播放 token/);
});

test('learning progress schema keeps per-user lesson history without cascades', async () => {
  for (const dialect of ['postgres', 'mysql', 'sqlite']) {
    const schema = await read(`src/config/db/schema.${dialect}.ts`);
    const lessonStart = schema.indexOf('export const lessonProgress = table(');
    const videoStart = schema.indexOf('export const videoProgress = table(');
    const mediaStart = schema.indexOf('export const mediaAsset = table(');
    assert.notEqual(lessonStart, -1);
    assert.notEqual(videoStart, -1);
    assert.notEqual(mediaStart, -1);

    const lessonBlock = schema.slice(lessonStart, videoStart);
    const videoBlock = schema.slice(videoStart, mediaStart);
    assert.match(lessonBlock, /userId: .*user_id/);
    assert.match(lessonBlock, /lessonId: .*lesson_id/);
    assert.match(lessonBlock, /completed/);
    assert.match(lessonBlock, /completedAt: .*completed_at/);
    assert.match(lessonBlock, /lastActivityAt: .*last_activity_at/);
    assert.match(lessonBlock, /uq_lesson_progress_user_lesson/);
    assert.match(videoBlock, /positionSeconds: .*position_seconds/);
    assert.match(videoBlock, /durationSeconds: .*duration_seconds/);
    assert.match(videoBlock, /updatedAt: .*updated_at/);
    assert.match(videoBlock, /uq_video_progress_user_lesson/);
    assert.doesNotMatch(
      `${lessonBlock}\n${videoBlock}`,
      /onDelete: ['"]cascade['"]/s
    );
  }
});

test('progress policy validates payload and preserves completed state', async () => {
  const policyExists = await exists('src/modules/learning/policy.ts');
  assert.equal(policyExists, true, 'learning policy module must exist');
  if (!policyExists) return;

  const policy = await import('../../src/modules/learning/policy.ts');
  assert.deepEqual(
    policy.assertProgressPayload({ completed: true, positionSeconds: 120 }),
    { completed: true, positionSeconds: 120 }
  );
  assert.throws(
    () => policy.assertProgressPayload({}),
    (error) => error.code === 'PROGRESS_INVALID'
  );
  assert.throws(
    () => policy.assertProgressPayload({ positionSeconds: -1 }),
    (error) => error.code === 'PROGRESS_INVALID'
  );
  assert.throws(
    () => policy.assertProgressPayload({ completed: 'yes' }),
    (error) => error.code === 'PROGRESS_INVALID'
  );
  assert.doesNotThrow(() => policy.assertPositionWithinDuration(120, 600));
  assert.throws(
    () => policy.assertPositionWithinDuration(601, 600),
    (error) => error.code === 'PROGRESS_INVALID'
  );
  assert.equal(policy.mergeCompleted(true, false), true);
  assert.equal(policy.mergeCompleted(false, true), true);
  assert.equal(policy.mergeCompleted(false, undefined), false);
});

test('learning service uses transaction, verified access, and own progress rows', async () => {
  const serviceExists = await exists('src/modules/learning/service.ts');
  assert.equal(serviceExists, true, 'learning service module must exist');
  if (!serviceExists) return;

  const service = await read('src/modules/learning/service.ts');
  assert.match(service, /db\(\)\.transaction/);
  assert.match(service, /hasActiveCourseAccess/);
  assert.match(service, /lessonProgress/);
  assert.match(service, /videoProgress/);
  assert.match(service, /isPublished/);
  assert.match(service, /userId/);
  assert.doesNotMatch(service, /insert\(courseAccessGrant\)/);
  assert.doesNotMatch(service, /update\(courseAccessGrant\)/);
  assert.doesNotMatch(service, /delete\(courseAccessGrant\)/);
});

test('learning routes expose only the frozen me endpoints and auth boundaries', async () => {
  const paths = [
    'src/routes/api/me/courses.ts',
    'src/routes/api/me/courses/$courseId.ts',
    'src/routes/api/me/courses/$courseId/progress.ts',
    'src/routes/api/me/lessons/$lessonId.ts',
    'src/routes/api/me/lessons/$lessonId/progress.ts',
  ];
  for (const path of paths) {
    assert.equal(await exists(path), true, `${path} must exist`);
    const route = await read(path);
    assert.match(route, /requireActiveSessionUser/);
    assert.match(route, /respData|respPage/);
  }

  const progressRoute = await read(
    'src/routes/api/me/lessons/$lessonId/progress.ts'
  );
  assert.match(progressRoute, /requireSafeMutationOrigin/);
  assert.match(progressRoute, /PUT/);
  assert.equal(
    await exists('src/routes/api/me/lessons/$lessonId/playback-token.ts'),
    true,
    'media playback route must be implemented for the frozen API'
  );
});

test('learning error contract and PostgreSQL migration are tracked', async () => {
  const response = await read('src/lib/resp.ts');
  assert.match(response, /PROGRESS_INVALID: 400/);

  const entries = await readdir(new URL('../../drizzle/', import.meta.url));
  const migration = (
    await Promise.all(
      entries
        .filter((entry) => entry.endsWith('.sql'))
        .map((entry) => read(`drizzle/${entry}`))
    )
  ).join('\n');
  assert.match(migration, /CREATE TABLE "lesson_progress"/);
  assert.match(migration, /CREATE TABLE "video_progress"/);
  assert.match(migration, /uq_lesson_progress_user_lesson/);
  assert.match(migration, /uq_video_progress_user_lesson/);
});
