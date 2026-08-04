/**
 * Assignment versioning behavior against a real PostgreSQL.
 *
 * Covers the dev-branch versioned assignment workflow at the service level:
 * - optimistic-lock conflicts on publish/update (expectedCurrentVersionId)
 * - snapshot semantics after restore: learners keep reading/submitting the
 *   published version until a new publish
 * - concurrent restore vs submit and concurrent update vs publish races
 *
 * Uses the real migrated schema (like edge-assignment-quota-behavior) with a
 * self-contained course/lesson/assignment created per run, then cleans up.
 * Skips when DATABASE_URL is unset.
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { and, eq, inArray, isNull } from 'drizzle-orm';

import { errorCode, runConcurrent, summarize } from './helpers/concurrency.mjs';

const { db, closeDb } = await import('../../src/core/db/index.ts');
const schema = await import('../../src/config/db/schema.ts');
const { getUuid } = await import('../../src/lib/hash.ts');

const RUN = `ver-${Date.now().toString(36)}`;
const TEACHER_ID = `teacher-${RUN}`;
const LEARNER_ID = `learner-${RUN}`;
const COURSE_ID = `course-${RUN}`;
const CHAPTER_ID = `chapter-${RUN}`;
const LESSON_ID = `lesson-${RUN}`;

const doc = (text) => ({
  type: 'doc',
  content: [{ type: 'paragraph', content: [{ type: 'text', text }] }],
});

const createdAssignmentIds = [];

async function createFixture() {
  const database = db();
  const now = new Date();
  const future = new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000);

  await database.insert(schema.user).values([
    {
      id: TEACHER_ID,
      name: 'Versioning Teacher',
      email: `teacher-${RUN}@fixture.test`,
      emailVerified: true,
      isActive: true,
      image: null,
      utmSource: '',
      ip: '',
      locale: '',
    },
    {
      id: LEARNER_ID,
      name: 'Versioning Learner',
      email: `learner-${RUN}@fixture.test`,
      emailVerified: true,
      isActive: true,
      image: null,
      utmSource: '',
      ip: '',
      locale: '',
    },
  ]);

  await database.insert(schema.course).values({
    id: COURSE_ID,
    title: `Versioning Course ${RUN}`,
    category: '',
    excerpt: 'Versioning course excerpt',
    contentHtml: '<p>Versioning course</p>',
    coverAssetId: null,
    accessPolicy: 'restricted',
    accessDays: null,
    isPublished: false,
    draftVersion: 1,
    publishedVersionId: null,
    publishedAt: null,
    sortOrder: 0,
    createdBy: TEACHER_ID,
    createdAt: now,
    updatedAt: now,
    deletedAt: null,
  });

  await database.insert(schema.courseTeacher).values({
    id: getUuid(),
    courseId: COURSE_ID,
    teacherUserId: TEACHER_ID,
    assignedBy: TEACHER_ID,
    createdAt: now,
  });

  await database.insert(schema.chapter).values({
    id: CHAPTER_ID,
    courseId: COURSE_ID,
    title: 'Versioning Chapter',
    sortOrder: 0,
    unlockDay: 0,
    createdBy: TEACHER_ID,
    deletedAt: null,
  });

  await database.insert(schema.lesson).values({
    id: LESSON_ID,
    chapterId: CHAPTER_ID,
    title: 'Versioning Lesson',
    description: '',
    videoAssetId: null,
    assignmentId: null,
    isRequired: true,
    sortOrder: 0,
    createdBy: TEACHER_ID,
    deletedAt: null,
  });

  await database.insert(schema.courseAccessGrant).values({
    id: getUuid(),
    courseId: COURSE_ID,
    userId: LEARNER_ID,
    sourceType: 'edge-test',
    sourceId: COURSE_ID,
    startsAt: now,
    expiresAt: future,
    grantedBy: TEACHER_ID,
    reason: 'versioning fixture',
    revokedAt: null,
    revokedBy: null,
    revokeReason: null,
    createdAt: now,
  });
}

async function cleanupFixture() {
  const database = db();
  const assignmentIds = createdAssignmentIds.length
    ? createdAssignmentIds
    : await database
        .select({ id: schema.assignment.id })
        .from(schema.assignment)
        .where(eq(schema.assignment.courseId, COURSE_ID))
        .then((rows) => rows.map((row) => row.id));

  if (assignmentIds.length) {
    const submissionRows = await database
      .select({ id: schema.submission.id })
      .from(schema.submission)
      .where(inArray(schema.submission.assignmentId, assignmentIds));
    const submissionIds = submissionRows.map((row) => row.id);
    if (submissionIds.length) {
      await database
        .delete(schema.submissionReview)
        .where(inArray(schema.submissionReview.submissionId, submissionIds));
      await database
        .delete(schema.submissionAttachment)
        .where(
          inArray(schema.submissionAttachment.submissionId, submissionIds)
        );
      await database
        .delete(schema.submission)
        .where(inArray(schema.submission.id, submissionIds));
    }
    await database
      .delete(schema.lessonAssignment)
      .where(inArray(schema.lessonAssignment.assignmentId, assignmentIds));
    // The legacy lesson.assignment_id mirror also references the assignment.
    await database
      .update(schema.lesson)
      .set({ assignmentId: null })
      .where(eq(schema.lesson.id, LESSON_ID));
    // assignment <-> assignment_version FKs are circular; detach pointers first.
    await database
      .update(schema.assignment)
      .set({ currentVersionId: null, publishedVersionId: null })
      .where(inArray(schema.assignment.id, assignmentIds));
    await database
      .delete(schema.assignmentVersion)
      .where(inArray(schema.assignmentVersion.assignmentId, assignmentIds));
    await database
      .delete(schema.assignment)
      .where(inArray(schema.assignment.id, assignmentIds));
  }
  await database
    .delete(schema.courseAccessGrant)
    .where(eq(schema.courseAccessGrant.courseId, COURSE_ID));
  await database
    .delete(schema.courseTeacher)
    .where(eq(schema.courseTeacher.courseId, COURSE_ID));
  // course.published_version_id references course_version, so the course must
  // go first; chapter/lesson rows cascade from the course delete.
  await database.delete(schema.course).where(eq(schema.course.id, COURSE_ID));
  await database
    .delete(schema.courseVersion)
    .where(eq(schema.courseVersion.courseId, COURSE_ID));
  // Service writes audit rows with actor_id = our fixture users.
  await database
    .delete(schema.auditLog)
    .where(inArray(schema.auditLog.actorId, [TEACHER_ID, LEARNER_ID]));
  await database
    .delete(schema.user)
    .where(inArray(schema.user.id, [TEACHER_ID, LEARNER_ID]));
}

/**
 * Creates a fresh assignment, binds it to the lesson, publishes the assignment
 * FIRST (the course snapshot captures assignment.publishedVersionId) and only
 * then publishes the course.
 */
async function createPublishedAssignment(name = 'Versioned Assignment') {
  const { createAssignment, publishAssignment, updateLessonAssignments } =
    await import('../../src/modules/assignments/service.ts');
  const { publishCourse } =
    await import('../../src/modules/courses/content-service.ts');
  const detail = await createAssignment({
    courseId: COURSE_ID,
    name,
    contentDoc: doc('v1 初版正文'),
    changeNote: 'initial',
    createdBy: TEACHER_ID,
    auditContext: { ip: '127.0.0.1', userAgent: 'edge-test' },
  });
  createdAssignmentIds.push(detail.id);

  await updateLessonAssignments({
    lessonId: LESSON_ID,
    assignmentIds: [detail.id],
    actorId: TEACHER_ID,
    auditContext: { ip: '127.0.0.1', userAgent: 'edge-test' },
  });

  const published = await publishAssignment({
    assignmentId: detail.id,
    expectedCurrentVersionId: detail.currentVersionId,
    actorId: TEACHER_ID,
    auditContext: { ip: '127.0.0.1', userAgent: 'edge-test' },
  });
  assert.equal(published.publishedVersionId, published.currentVersionId);

  // Course publish must run after the assignment publish so the snapshot
  // binding points at a real published version.
  await publishCourse({
    courseId: COURSE_ID,
    expectedDraftVersion: 1,
    actorId: TEACHER_ID,
  });
  return published;
}

test('assignment versioning: optimistic locks, snapshot restore, and concurrent races', async (t) => {
  if (!process.env.DATABASE_URL?.trim()) {
    t.skip('DATABASE_URL not set');
    return;
  }
  await createFixture();
  try {
    const {
      getAssignmentDetail,
      publishAssignment,
      restoreAssignmentVersion,
      updateAssignment,
    } = await import('../../src/modules/assignments/service.ts');
    const { createSubmission, getLearnerAssignmentSummary } =
      await import('../../src/modules/submissions/service.ts');

    // ── 1. Optimistic lock on publish/update ──────────────────────────────
    await t.test(
      'publish with stale expectedCurrentVersionId returns VERSION_CONFLICT',
      async () => {
        const published = await createPublishedAssignment();
        await assert.rejects(
          () =>
            publishAssignment({
              assignmentId: published.id,
              expectedCurrentVersionId: 'stale-version-id',
              actorId: TEACHER_ID,
            }),
          (err) => err.code === 'VERSION_CONFLICT',
          'stale publish must conflict'
        );
      }
    );

    await t.test(
      'update with stale expectedCurrentVersionId conflicts; schedule-only update is lock-free',
      async () => {
        const detail = await getAssignmentDetail(createdAssignmentIds[0]);
        const currentVersionId = detail.currentVersionId;

        await assert.rejects(
          () =>
            updateAssignment({
              assignmentId: createdAssignmentIds[0],
              name: 'Should not win',
              contentDoc: doc('stale content'),
              expectedCurrentVersionId: 'stale-version-id',
              actorId: TEACHER_ID,
            }),
          (err) => err.code === 'VERSION_CONFLICT',
          'stale content update must conflict'
        );

        // Schedule-only changes do not move the version pointer and are lock-free.
        const scheduleOnly = await updateAssignment({
          assignmentId: createdAssignmentIds[0],
          dueAt: new Date(Date.now() + 24 * 3600 * 1000),
          actorId: TEACHER_ID,
        });
        assert.equal(scheduleOnly.currentVersionId, currentVersionId);
      }
    );

    // ── 2. Snapshot semantics ─────────────────────────────────────────────
    await t.test(
      'learner reads the published version and submits against it',
      async () => {
        const detail = await getAssignmentDetail(createdAssignmentIds[0]);
        const summary = await getLearnerAssignmentSummary({
          assignmentId: createdAssignmentIds[0],
          userId: LEARNER_ID,
        });
        assert.equal(summary.assignment.id, createdAssignmentIds[0]);
        assert.equal(summary.assignment.versionId, detail.publishedVersionId);
        assert.match(summary.assignment.contentText, /v1 初版正文/);

        const submission = await createSubmission({
          assignmentId: createdAssignmentIds[0],
          userId: LEARNER_ID,
          contentDoc: doc('学员提交 v1'),
          documentSchemaVersion: 1,
          expectedAssignmentVersionId: summary.assignment.versionId,
          auditContext: { ip: '127.0.0.1', userAgent: 'edge-test' },
        });
        assert.equal(
          submission.assignmentVersionId,
          summary.assignment.versionId
        );
      }
    );

    await t.test(
      'draft edit after publish does not change the learner-visible version',
      async () => {
        const before = await getLearnerAssignmentSummary({
          assignmentId: createdAssignmentIds[0],
          userId: LEARNER_ID,
        });
        const detail = await getAssignmentDetail(createdAssignmentIds[0]);
        const updated = await updateAssignment({
          assignmentId: createdAssignmentIds[0],
          name: 'Versioned Assignment v2',
          contentDoc: doc('v2 新草稿'),
          expectedCurrentVersionId: detail.currentVersionId,
          actorId: TEACHER_ID,
        });
        assert.notEqual(updated.currentVersionId, detail.currentVersionId);

        const after = await getLearnerAssignmentSummary({
          assignmentId: createdAssignmentIds[0],
          userId: LEARNER_ID,
        });
        assert.equal(after.assignment.versionId, before.assignment.versionId);
        assert.match(after.assignment.contentText, /v1 初版正文/);

        // Submitting with the OLD published version id still succeeds.
        const submission = await createSubmission({
          assignmentId: createdAssignmentIds[0],
          userId: LEARNER_ID,
          contentDoc: doc('学员仍提交 v1'),
          documentSchemaVersion: 1,
          expectedAssignmentVersionId: before.assignment.versionId,
          auditContext: { ip: '127.0.0.1', userAgent: 'edge-test' },
        });
        assert.equal(
          submission.assignmentVersionId,
          before.assignment.versionId
        );
      }
    );

    await t.test(
      'restore copies the old version without republishing; learners keep the published snapshot',
      async () => {
        const before = await getLearnerAssignmentSummary({
          assignmentId: createdAssignmentIds[0],
          userId: LEARNER_ID,
        });
        const versions =
          await import('../../src/modules/assignments/service.ts').then((m) =>
            m.listAssignmentVersions(createdAssignmentIds[0], {
              page: 1,
              pageSize: 50,
            })
          );
        const v1 = versions.items.find((item) => item.versionNo === 1);
        assert.ok(v1, 'v1 must exist');

        const restored = await restoreAssignmentVersion({
          assignmentId: createdAssignmentIds[0],
          versionId: v1.id,
          actorId: TEACHER_ID,
          auditContext: { ip: '127.0.0.1', userAgent: 'edge-test' },
        });
        // Restore creates a NEW current version; pointers never move backwards.
        assert.notEqual(restored.currentVersionId, v1.id);
        assert.equal(restored.currentVersion.versionNo, 3);

        const after = await getLearnerAssignmentSummary({
          assignmentId: createdAssignmentIds[0],
          userId: LEARNER_ID,
        });
        assert.equal(
          after.assignment.versionId,
          before.assignment.versionId,
          'published version must be untouched by restore'
        );
        assert.match(after.assignment.contentText, /v1 初版正文/);

        // Old published version remains submit-able after restore.
        const submission = await createSubmission({
          assignmentId: createdAssignmentIds[0],
          userId: LEARNER_ID,
          contentDoc: doc('恢复后仍可提交旧快照'),
          documentSchemaVersion: 1,
          expectedAssignmentVersionId: before.assignment.versionId,
          auditContext: { ip: '127.0.0.1', userAgent: 'edge-test' },
        });
        assert.equal(
          submission.assignmentVersionId,
          before.assignment.versionId
        );
      }
    );

    // ── 3. Concurrent races ───────────────────────────────────────────────
    await t.test(
      'concurrent restore + submit both complete consistently',
      async () => {
        const before = await getLearnerAssignmentSummary({
          assignmentId: createdAssignmentIds[0],
          userId: LEARNER_ID,
        });
        const versions =
          await import('../../src/modules/assignments/service.ts').then((m) =>
            m.listAssignmentVersions(createdAssignmentIds[0], {
              page: 1,
              pageSize: 50,
            })
          );
        const v1 = versions.items.find((item) => item.versionNo === 1);

        const results = await runConcurrent(2, (i) =>
          i === 0
            ? restoreAssignmentVersion({
                assignmentId: createdAssignmentIds[0],
                versionId: v1.id,
                actorId: TEACHER_ID,
              })
            : createSubmission({
                assignmentId: createdAssignmentIds[0],
                userId: LEARNER_ID,
                contentDoc: doc('并发提交'),
                documentSchemaVersion: 1,
                expectedAssignmentVersionId: before.assignment.versionId,
                auditContext: { ip: '127.0.0.1', userAgent: 'edge-test' },
              })
        );
        const { fulfilled, rejected } = summarize(results);
        assert.equal(
          rejected.length,
          0,
          `no operation may fail: ${JSON.stringify(results.map((r) => r.reason?.code))}`
        );
        assert.equal(fulfilled.length, 2);

        const after = await getLearnerAssignmentSummary({
          assignmentId: createdAssignmentIds[0],
          userId: LEARNER_ID,
        });
        assert.equal(
          after.assignment.versionId,
          before.assignment.versionId,
          'restore must not change what learners submit against'
        );
        const finalDetail = await getAssignmentDetail(createdAssignmentIds[0]);
        assert.ok(
          finalDetail.currentVersionId,
          'current version pointer stays valid'
        );
      }
    );

    await t.test(
      'concurrent content updates with the same expected version: exactly one wins',
      async () => {
        // Fresh assignment so the race starts from a single baseline version.
        const { createAssignment, updateLessonAssignments } =
          await import('../../src/modules/assignments/service.ts');
        const detail = await createAssignment({
          courseId: COURSE_ID,
          name: 'Race Assignment',
          contentDoc: doc('race baseline'),
          changeNote: 'race',
          createdBy: TEACHER_ID,
          auditContext: { ip: '127.0.0.1', userAgent: 'edge-test' },
        });
        createdAssignmentIds.push(detail.id);
        await updateLessonAssignments({
          lessonId: LESSON_ID,
          assignmentIds: [detail.id],
          actorId: TEACHER_ID,
          auditContext: { ip: '127.0.0.1', userAgent: 'edge-test' },
        });

        const results = await runConcurrent(2, (i) =>
          updateAssignment({
            assignmentId: detail.id,
            name: `Race Update ${i}`,
            contentDoc: doc(`race update ${i}`),
            expectedCurrentVersionId: detail.currentVersionId,
            actorId: TEACHER_ID,
          })
        );
        const { fulfilled, rejected } = summarize(results);
        assert.equal(
          fulfilled.length,
          1,
          'exactly one content update may win the version pointer'
        );
        assert.equal(rejected.length, 1);
        // The loser must be a conflict. The pointer check reads without a row
        // lock, so on some interleavings the DB unique index on
        // (assignment_id, version_no) fires instead of VERSION_CONFLICT.
        const loser = rejected[0];
        const uniqueConflict =
          await import('../../src/lib/database-errors.ts').then((m) =>
            m.isDatabaseUniqueConflict(loser.reason)
          );
        assert.ok(
          loser.reason?.code === 'VERSION_CONFLICT' || uniqueConflict,
          `loser must fail with VERSION_CONFLICT or a unique violation, got: ${loser.reason?.code}`
        );

        const final = await getAssignmentDetail(detail.id);
        assert.equal(final.currentVersion.versionNo, 2);
        assert.equal(final.publishedVersionId, null);
      }
    );

    await t.test(
      'concurrent update + publish with the same expected version both succeed and keep snapshot semantics',
      async () => {
        // update writes current_version_id, publish writes published_version_id:
        // they do not contend, and publish publishes the version the publisher
        // saw (the expected snapshot), never the newer draft.
        const { createAssignment, updateLessonAssignments } =
          await import('../../src/modules/assignments/service.ts');
        const detail = await createAssignment({
          courseId: COURSE_ID,
          name: 'Publish Race Assignment',
          contentDoc: doc('publish race baseline'),
          changeNote: 'publish race',
          createdBy: TEACHER_ID,
          auditContext: { ip: '127.0.0.1', userAgent: 'edge-test' },
        });
        createdAssignmentIds.push(detail.id);
        await updateLessonAssignments({
          lessonId: LESSON_ID,
          assignmentIds: [detail.id],
          actorId: TEACHER_ID,
          auditContext: { ip: '127.0.0.1', userAgent: 'edge-test' },
        });

        const results = await runConcurrent(2, (i) =>
          i === 0
            ? updateAssignment({
                assignmentId: detail.id,
                name: 'Publish Race Updated',
                contentDoc: doc('publish race update'),
                expectedCurrentVersionId: detail.currentVersionId,
                actorId: TEACHER_ID,
              })
            : publishAssignment({
                assignmentId: detail.id,
                expectedCurrentVersionId: detail.currentVersionId,
                actorId: TEACHER_ID,
              })
        );
        const { fulfilled, rejected } = summarize(results);
        assert.equal(
          rejected.length,
          0,
          JSON.stringify(results.map((r) => r.reason?.code))
        );
        assert.equal(fulfilled.length, 2);

        const final = await getAssignmentDetail(detail.id);
        assert.equal(
          final.currentVersion.versionNo,
          2,
          'update wins the current pointer'
        );
        assert.equal(
          final.publishedVersionId,
          detail.currentVersionId,
          'publish pins the expected version as the published snapshot'
        );
        assert.equal(final.publishedVersion.versionNo, 1);
      }
    );
  } finally {
    await cleanupFixture();
  }
  await closeDb();
});
