import assert from 'node:assert/strict';
import { access, readFile } from 'node:fs/promises';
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

test('chapter schema carries unlock_day across all dialects with default 1', async () => {
  for (const dialect of ['postgres', 'mysql', 'sqlite']) {
    const schema = await read(`src/config/db/schema.${dialect}.ts`);
    const start = schema.indexOf('export const chapter = table(');
    const end = schema.indexOf('export const lesson = table(', start);
    const block = schema.slice(start, end);
    assert.match(block, /unlockDay: .*unlock_day/);
    assert.match(block, /default\(1\)/);
    assert.match(block, /notNull\(\)/);
  }
});

test('drizzle migration adds unlock_day and ships a rollback', async () => {
  const entries = (await read('drizzle/meta/_journal.json'))
    .match(/"tag": "([^"]+)"/g)
    .map((entry) => entry.match(/"tag": "([^"]+)"/)[1]);
  assert.ok(entries.length > 0, 'migration journal must not be empty');

  // 迁移日志是追加历史：unlock_day 迁移不一定是最后一条（批次 B 在其后新增
  // rate_limit_event 迁移）。按内容定位包含 unlock_day 变更的迁移。
  let target = null;
  for (const tag of [...entries].reverse()) {
    if (
      (await read(`drizzle/${tag}.sql`)).includes(
        'ALTER TABLE "chapter" ADD COLUMN "unlock_day"'
      )
    ) {
      target = tag;
      break;
    }
  }
  assert.ok(target, 'must find the unlock_day migration in the journal');

  const migration = await read(`drizzle/${target}.sql`);
  assert.match(
    migration,
    /ALTER TABLE "chapter" ADD COLUMN "unlock_day" integer DEFAULT 1 NOT NULL/
  );
  assert.equal(await exists(`drizzle/rollback/${target}.sql`), true);
  const rollback = await read(`drizzle/rollback/${target}.sql`);
  assert.match(rollback, /ALTER TABLE "chapter" DROP COLUMN "unlock_day"/);
});

test('unlock utility freezes Beijing-day semantics and default 1', async () => {
  const source = await read('src/lib/course-unlock.ts');
  assert.match(source, /UNLOCK_TIME_ZONE = 'Asia\/Shanghai'/);
  assert.match(source, /parseUnlockDay/);
  assert.match(source, /effectiveGrantIntervals/);
  assert.match(source, /countElapsedDays/);
  assert.match(source, /computeUnlockAt/);
  assert.match(source, /computeChapterUnlock/);
  assert.match(source, /revokedAt/);
  assert.doesNotMatch(source, /Intl\.DateTimeFormat/);

  const unlock = await import('../../src/lib/course-unlock.ts');
  assert.equal(unlock.parseUnlockDay(undefined), 1);
  assert.equal(unlock.parseUnlockDay(0), 1);
  assert.equal(unlock.parseUnlockDay(2), 2);
  assert.equal(unlock.computeChapterUnlock([], 1).unlockState, 'locked');
});

test('LESSON_LOCKED is a registered 403 error code', async () => {
  const resp = await read('src/lib/resp.ts');
  assert.match(resp, /LESSON_LOCKED: 403/);
  assert.match(resp, /LESSON_LOCKED: '章节尚未解锁'/);
});

test('learner directory returns unlock fields and title-only locked lessons', async () => {
  const service = await read('src/modules/learning/service.ts');
  assert.match(service, /unlockDay/);
  assert.match(service, /unlockAt/);
  assert.match(service, /unlockState/);
  assert.match(service, /lessons: locked\s*\?/);
  assert.match(service, /computeChapterUnlock/);
  const lockedLessonProjection = service.slice(
    service.indexOf('lessons: locked'),
    service.indexOf('}),\n        };')
  );
  assert.match(lockedLessonProjection, /description/);
  assert.match(lockedLessonProjection, /assignmentIds/);
});

test('learning lesson and progress endpoints enforce LESSON_LOCKED', async () => {
  const service = await read('src/modules/learning/service.ts');
  assert.match(service, /LESSON_LOCKED/);
  assert.match(service, /isCourseChapterUnlocked/);
  assert.match(service, /getCourseElapsedDays/);
  const lessonGate = service.slice(
    service.indexOf('export async function getLearnerLesson('),
    service.indexOf('export async function updateLessonProgress(')
  );
  const progressGate = service.slice(
    service.indexOf('export async function updateLessonProgress('),
    service.indexOf('async function getCourseProgressCount(')
  );
  assert.match(lessonGate, /assertLessonUnlocked/);
  assert.match(progressGate, /assertLessonUnlocked/);
});

test('playback token issuance checks chapter unlock inside the same transaction', async () => {
  const service = await read('src/modules/media/playback-service.ts');
  assert.match(service, /LESSON_LOCKED/);
  assert.match(service, /isCourseChapterUnlocked/);
  assert.match(service, /getCourseElapsedDays/);
  const gate = service.slice(
    service.indexOf('async function assertLearnerPlaybackAccess('),
    service.indexOf('export async function issueLearnerPlaybackToken(')
  );
  assert.match(gate, /hasActiveCourseAccess/);
  assert.match(gate, /LESSON_LOCKED/);
});

test('assignment and submission endpoints gate locked lessons', async () => {
  const service = await read('src/modules/submissions/service.ts');
  assert.match(service, /LESSON_LOCKED/);
  assert.match(service, /isCourseChapterUnlocked/);
  assert.match(service, /assertAssignmentLessonUnlocked/);
  // 目录只列已解锁章节作业：有效访问下按章节解锁状态过滤。
  const listSection = service.slice(
    service.indexOf('export async function listLearnerCourseAssignments('),
    service.indexOf('async function getSubmissionContext(')
  );
  assert.match(listSection, /hasActiveAccess && accessPolicy === 'restricted'/);
  assert.match(
    listSection,
    /isCourseChapterUnlocked\(item\.chapterUnlockDay, elapsedDays\)/
  );
  // 历史提交仍可读：无有效资格时不应用解锁门禁。
  assert.match(
    service,
    /context\.accessPolicy !== 'restricted' \|\| !hasActiveAccess\) return;/
  );
});

test('attachment and download-token endpoints gate locked lessons only while active', async () => {
  const service = await read('src/modules/media/download-service.ts');
  assert.match(service, /LESSON_LOCKED/);
  assert.match(service, /isCourseChapterUnlocked/);
  assert.match(
    service,
    /current\.allowed && current\.chapterUnlockDay !== null/
  );
  assert.match(service, /历史提交仍保持可读/);
  // 免费课程不参与解锁：free 分支不携带 chapterUnlockDay，避免误判 LESSON_LOCKED。
  assert.match(
    service,
    /accessPolicy === 'free'[\s\S]{0,140}chapterUnlockDay: null/
  );
});

test('course access read service exposes all grants without lifecycle writes', async () => {
  const service = await read('src/modules/course-access/service.ts');
  assert.match(service, /listAllCourseAccessGrants/);
  assert.match(service, /getCourseElapsedDays/);
  assert.match(service, /countElapsedDays/);
  assert.doesNotMatch(service, /insert\(courseAccessGrant\)/);
  assert.doesNotMatch(service, /update\(courseAccessGrant\)/);
  assert.doesNotMatch(service, /delete\(courseAccessGrant\)/);
});

test('published snapshot normalizes unlockDay and carries chapter unlock through lessons', async () => {
  const service = await read('src/modules/courses/lifecycle-service.ts');
  assert.match(service, /parseUnlockDay\(rawChapter\.unlockDay\)/);
  assert.match(service, /unlockDay: parseUnlockDay\(item\.unlockDay\)/);
  assert.match(service, /chapterUnlockDay/);
  assert.match(service, /parsePublishedCourseSnapshot\(row\.snapshotJson\)/);
});

test('admin chapter create and update accept a positive unlockDay', async () => {
  const service = await read('src/modules/courses/content-service.ts');
  assert.match(service, /unlockDay 必须是正整数/);
  assert.match(service, /unlockDay\?: number/);
  const create = service.slice(
    service.indexOf('export async function createChapter('),
    service.indexOf('export async function getChapterCourseId(')
  );
  const update = service.slice(
    service.indexOf('export async function updateChapter('),
    service.indexOf('export async function softDeleteChapter(')
  );
  assert.match(create, /unlockDay/);
  assert.match(update, /unlockDay/);
  const createRoute = await read(
    'src/routes/api/admin/courses/$courseId/chapters.ts'
  );
  const updateRoute = await read('src/routes/api/admin/chapters/$chapterId.ts');
  assert.match(createRoute, /unlockDay/);
  assert.match(updateRoute, /unlockDay/);
});
