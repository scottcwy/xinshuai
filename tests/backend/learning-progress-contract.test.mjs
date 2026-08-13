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
  assert.equal(policy.mergeCompleted(true, false), false);
  assert.equal(policy.mergeCompleted(true, undefined), true);
  assert.equal(policy.mergeCompleted(true, true), true);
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

test('learning progress writes use atomic PostgreSQL upserts for both progress rows', async () => {
  const service = await read('src/modules/learning/service.ts');
  const updateBlock = service.slice(
    service.indexOf('export async function updateLessonProgress'),
    service.indexOf('async function getCourseProgressCount')
  );

  assert.match(
    updateBlock,
    /insert\(lessonProgress\)[\s\S]*onConflictDoUpdate\([\s\S]*target: \[lessonProgress\.userId, lessonProgress\.lessonId\]/
  );
  assert.match(
    updateBlock,
    /insert\(videoProgress\)[\s\S]*onConflictDoUpdate\([\s\S]*target: \[videoProgress\.userId, videoProgress\.lessonId\]/
  );
  assert.match(updateBlock, /lessonProgress\.completed[\s\S]*OR/);
  assert.doesNotMatch(updateBlock, /GREATEST\(/);
  assert.doesNotMatch(
    updateBlock,
    /const \[existingLessonProgress\][\s\S]*const \[existingVideoProgress\][\s\S]*if \(existingLessonProgress\)/
  );
});

test(
  'PostgreSQL accepts concurrent learner progress creation and preserves rewind/completion semantics',
  { skip: process.env.LEARNING_PROGRESS_POSTGRES_TEST !== 'true' },
  async () => {
    assert.match(
      process.env.DATABASE_PROVIDER || '',
      /^(postgres|postgresql)$/,
      'this integration test requires DATABASE_PROVIDER=postgres'
    );

    const { and, eq } = await import('drizzle-orm');
    const { closeDb, db } = await import('../../src/core/db/index.ts');
    const { lessonProgress, mediaAsset, user, videoProgress } =
      await import('../../src/config/db/schema.ts');
    const { updateLessonProgress } =
      await import('../../src/modules/learning/service.ts');

    const userEmail =
      process.env.LEARNING_PROGRESS_TEST_EMAIL || 'student.test@example.com';
    const lessonId = '28aa23e2-e3ba-493b-b9c6-8f54e4ed80ef';
    const videoAssetId = 'f7a756b1-a48c-4a8a-8b1e-579d3e4545e8';
    const database = db();

    const [learner] = await database
      .select({ id: user.id })
      .from(user)
      .where(eq(user.email, userEmail))
      .limit(1);
    assert.ok(learner, `learner account ${userEmail} must exist`);

    const [asset] = await database
      .select({
        id: mediaAsset.id,
        durationSeconds: mediaAsset.durationSeconds,
      })
      .from(mediaAsset)
      .where(eq(mediaAsset.id, videoAssetId))
      .limit(1);
    assert.ok(asset, `video asset ${videoAssetId} must exist`);
    assert.ok(
      (asset.durationSeconds ?? 0) >= 600,
      `fixture ${videoAssetId} must be at least 600 seconds`
    );

    const lessonWhere = and(
      eq(lessonProgress.userId, learner.id),
      eq(lessonProgress.lessonId, lessonId)
    );
    const videoWhere = and(
      eq(videoProgress.userId, learner.id),
      eq(videoProgress.lessonId, lessonId)
    );
    const previousLesson = await database
      .select()
      .from(lessonProgress)
      .where(lessonWhere)
      .limit(1);
    const previousVideo = await database
      .select()
      .from(videoProgress)
      .where(videoWhere)
      .limit(1);

    try {
      await database.delete(videoProgress).where(videoWhere);
      await database.delete(lessonProgress).where(lessonWhere);

      const now = new Date();
      await Promise.all([
        updateLessonProgress(
          learner.id,
          lessonId,
          { positionSeconds: 42 },
          now
        ),
        updateLessonProgress(
          learner.id,
          lessonId,
          { positionSeconds: 43 },
          now
        ),
        updateLessonProgress(
          learner.id,
          lessonId,
          { completed: true, positionSeconds: 44 },
          now
        ),
      ]);

      const [createdLesson] = await database
        .select()
        .from(lessonProgress)
        .where(lessonWhere)
        .limit(1);
      const [createdVideo] = await database
        .select()
        .from(videoProgress)
        .where(videoWhere)
        .limit(1);
      assert.equal(createdLesson?.completed, true);
      assert.ok(createdVideo);

      await updateLessonProgress(learner.id, lessonId, {
        positionSeconds: 600,
      });
      await updateLessonProgress(learner.id, lessonId, { positionSeconds: 5 });
      const [rewound] = await database
        .select()
        .from(videoProgress)
        .where(videoWhere)
        .limit(1);
      assert.equal(rewound?.positionSeconds, 5);

      await updateLessonProgress(learner.id, lessonId, {
        completed: false,
        positionSeconds: 5,
      });
      const [completion] = await database
        .select()
        .from(lessonProgress)
        .where(lessonWhere)
        .limit(1);
      assert.equal(completion?.completed, false);
      assert.equal(completion?.completedAt, null);

      // position-only 上报不得在取消完成后重新置为完成，也不得清空已完成的态。
      await updateLessonProgress(learner.id, lessonId, { positionSeconds: 6 });
      const [afterPositionOnlyCancel] = await database
        .select()
        .from(lessonProgress)
        .where(lessonWhere)
        .limit(1);
      assert.equal(afterPositionOnlyCancel?.completed, false);

      // 取消后可重新标记完成；再次 position-only 上报保持完成态。
      await updateLessonProgress(learner.id, lessonId, {
        completed: true,
        positionSeconds: 6,
      });
      await updateLessonProgress(learner.id, lessonId, { positionSeconds: 7 });
      const [afterRemark] = await database
        .select()
        .from(lessonProgress)
        .where(lessonWhere)
        .limit(1);
      assert.equal(afterRemark?.completed, true);
    } finally {
      await database.delete(videoProgress).where(videoWhere);
      await database.delete(lessonProgress).where(lessonWhere);
      if (previousLesson.length > 0) {
        await database.insert(lessonProgress).values(previousLesson);
      }
      if (previousVideo.length > 0) {
        await database.insert(videoProgress).values(previousVideo);
      }
      await closeDb();
    }
  }
);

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
