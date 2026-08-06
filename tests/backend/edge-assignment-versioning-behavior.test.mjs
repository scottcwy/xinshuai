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
const FOREIGN_COURSE_ID = `course-foreign-${RUN}`;
const CHAPTER_ID = `chapter-${RUN}`;
const LOCKED_CHAPTER_ID = `chapter-locked-${RUN}`;
const FOREIGN_CHAPTER_ID = `chapter-foreign-${RUN}`;
const LESSON_ID = `lesson-${RUN}`;
const PUBLISH_LESSON_ID = `lesson-publish-${RUN}`;
const FOREIGN_LESSON_ID = `lesson-foreign-${RUN}`;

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
  await database.insert(schema.course).values({
    id: FOREIGN_COURSE_ID,
    title: `Foreign Versioning Course ${RUN}`,
    category: '',
    excerpt: 'Foreign versioning course excerpt',
    contentHtml: '<p>Foreign versioning course</p>',
    coverAssetId: null,
    accessPolicy: 'free',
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
    sortOrder: 1,
    unlockDay: 0,
    createdBy: TEACHER_ID,
    deletedAt: null,
  });
  await database.insert(schema.chapter).values({
    id: LOCKED_CHAPTER_ID,
    courseId: COURSE_ID,
    title: 'Locked Versioning Chapter',
    sortOrder: 0,
    unlockDay: 30,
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
    updatedAt: now,
    deletedAt: null,
  });
  await database.insert(schema.chapter).values({
    id: FOREIGN_CHAPTER_ID,
    courseId: FOREIGN_COURSE_ID,
    title: 'Foreign Versioning Chapter',
    sortOrder: 0,
    unlockDay: 0,
    createdBy: TEACHER_ID,
    deletedAt: null,
  });
  await database.insert(schema.lesson).values({
    id: FOREIGN_LESSON_ID,
    chapterId: FOREIGN_CHAPTER_ID,
    title: 'Foreign Versioning Lesson',
    description: '',
    videoAssetId: null,
    assignmentId: null,
    isRequired: true,
    sortOrder: 0,
    createdBy: TEACHER_ID,
    updatedAt: now,
    deletedAt: null,
  });
  await database.insert(schema.lesson).values({
    id: PUBLISH_LESSON_ID,
    chapterId: LOCKED_CHAPTER_ID,
    title: 'Assignment Publish Lesson',
    description: '',
    videoAssetId: null,
    assignmentId: null,
    isRequired: false,
    sortOrder: 1,
    createdBy: TEACHER_ID,
    updatedAt: now,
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
      .where(inArray(schema.lesson.id, [LESSON_ID, PUBLISH_LESSON_ID]));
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
  await database
    .delete(schema.course)
    .where(eq(schema.course.id, FOREIGN_COURSE_ID));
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
async function updateLessonBinding(
  lessonId,
  assignmentIds,
  actorId = TEACHER_ID
) {
  const { listLessonAssignmentIds, updateLessonAssignments } =
    await import('../../src/modules/assignments/service.ts');
  const current = await listLessonAssignmentIds(lessonId);
  return updateLessonAssignments({
    lessonId,
    assignmentIds,
    expectedUpdatedAt: current.updatedAt,
    actorId,
    auditContext: { ip: '127.0.0.1', userAgent: 'edge-test' },
  });
}

async function createPublishedAssignment(name = 'Versioned Assignment') {
  const { createAssignment, publishAssignment } =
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

  await updateLessonBinding(LESSON_ID, [detail.id]);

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
  try {
    await createFixture();
    const {
      createAssignment,
      getAssignmentDetail,
      listLessonAssignmentIds,
      publishAssignment,
      restoreAssignmentVersion,
      softDeleteAssignment,
      updateAssignment,
      updateLessonAssignments,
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

    await t.test(
      'concurrent lesson binding replacements accept one version and reject the stale writer',
      async () => {
        const first = await createAssignment({
          courseId: COURSE_ID,
          name: 'Binding Race One',
          contentDoc: doc('binding race one'),
          createdBy: TEACHER_ID,
        });
        const second = await createAssignment({
          courseId: COURSE_ID,
          name: 'Binding Race Two',
          contentDoc: doc('binding race two'),
          createdBy: TEACHER_ID,
        });
        createdAssignmentIds.push(first.id, second.id);

        const baseline = await listLessonAssignmentIds(PUBLISH_LESSON_ID);
        const results = await runConcurrent(2, (index) =>
          updateLessonAssignments({
            lessonId: PUBLISH_LESSON_ID,
            assignmentIds: [index === 0 ? first.id : second.id],
            expectedUpdatedAt: baseline.updatedAt,
            actorId: TEACHER_ID,
          })
        );
        const { fulfilled, rejected } = summarize(results);
        assert.equal(fulfilled.length, 1);
        assert.equal(rejected.length, 1);
        assert.equal(rejected[0].reason?.code, 'VERSION_CONFLICT');

        const final = await listLessonAssignmentIds(PUBLISH_LESSON_ID);
        assert.deepEqual(
          final.assignmentIds,
          [fulfilled[0].value.assignmentIds[0]],
          'the stale writer must not overwrite the winning binding'
        );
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
        const { createAssignment } =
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
        await updateLessonBinding(LESSON_ID, [detail.id]);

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
        const { createAssignment } =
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
        await updateLessonBinding(LESSON_ID, [detail.id]);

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

    await t.test(
      'course, lesson, and direct assignment reads share the published snapshot version',
      async () => {
        const { createAssignment, publishAssignment, updateAssignment } =
          await import('../../src/modules/assignments/service.ts');
        const { publishCourse } =
          await import('../../src/modules/courses/content-service.ts');
        const { getLearnerCourse, getLearnerLesson } =
          await import('../../src/modules/learning/service.ts');
        const { getLearnerAssignmentSummary, listLearnerCourseAssignments } =
          await import('../../src/modules/submissions/service.ts');

        const detail = await createAssignment({
          courseId: COURSE_ID,
          name: 'Snapshot Boundary Assignment',
          contentDoc: doc('边界版本 v1'),
          changeNote: 'snapshot boundary',
          createdBy: TEACHER_ID,
          auditContext: { ip: '127.0.0.1', userAgent: 'edge-test' },
        });
        createdAssignmentIds.push(detail.id);

        // Publishing requires one valid binding. Attach it to a temporary
        // lesson first, then attach the published assignment to the target
        // lesson to reproduce the learner entry flow without changing that
        // admin-side publish rule.
        await updateLessonBinding(PUBLISH_LESSON_ID, [detail.id]);
        const v1 = await publishAssignment({
          assignmentId: detail.id,
          expectedCurrentVersionId: detail.currentVersionId,
          actorId: TEACHER_ID,
        });
        await updateLessonBinding(LESSON_ID, [detail.id]);
        await publishCourse({
          courseId: COURSE_ID,
          expectedDraftVersion: 1,
          actorId: TEACHER_ID,
        });

        const readProjection = async (courseVersionId) => {
          const [course, lesson, direct, courseAssignments] = await Promise.all(
            [
              getLearnerCourse(
                LEARNER_ID,
                COURSE_ID,
                new Date(),
                courseVersionId
              ),
              getLearnerLesson(
                LEARNER_ID,
                LESSON_ID,
                new Date(),
                courseVersionId
              ),
              getLearnerAssignmentSummary({
                assignmentId: detail.id,
                userId: LEARNER_ID,
                courseVersionId,
              }),
              listLearnerCourseAssignments({
                courseId: COURSE_ID,
                userId: LEARNER_ID,
                courseVersionId,
              }),
            ]
          );
          const courseAssignment = courseAssignments.items.find(
            (item) => item.assignment.id === detail.id
          );
          const lessonAssignment = lesson.assignments.find(
            (item) => item.id === detail.id
          );
          assert.ok(
            courseAssignment,
            'course assignment projection must exist'
          );
          assert.ok(
            lessonAssignment,
            'lesson assignment projection must exist'
          );
          assert.equal(
            courseAssignments.items.filter(
              (item) => item.assignment.id === detail.id
            ).length,
            1,
            'course assignment projection must deduplicate repeated lesson bindings'
          );
          assert.equal(
            courseAssignments.courseVersionId,
            course.courseVersionId
          );
          return { course, lesson, direct, courseAssignment, lessonAssignment };
        };

        const assertProjection = (
          projection,
          versionId,
          courseVersionId,
          content
        ) => {
          const snapshotBindings = projection.course.chapters
            .flatMap((chapter) => chapter.lessons)
            .flatMap((lesson) => lesson.assignmentIds ?? []);
          assert.equal(
            snapshotBindings.filter(
              (assignmentId) => assignmentId === detail.id
            ).length,
            1,
            'the learner course projection only exposes the unlocked binding'
          );
          assert.equal(projection.course.courseVersionId, courseVersionId);
          assert.equal(projection.lessonAssignment.id, detail.id);
          assert.equal(projection.lessonAssignment.versionId, versionId);
          assert.equal(projection.lesson.courseVersionId, courseVersionId);
          assert.match(projection.lessonAssignment.contentText, content);
          assert.equal(projection.direct.assignment.id, detail.id);
          assert.equal(projection.direct.assignment.versionId, versionId);
          assert.equal(projection.direct.courseVersionId, courseVersionId);
          assert.match(projection.direct.assignment.contentText, content);
          assert.equal(projection.courseAssignment.assignment.id, detail.id);
          assert.equal(
            projection.courseAssignment.assignment.versionId,
            versionId
          );
          assert.equal(
            projection.courseAssignment.courseVersionId,
            courseVersionId
          );
          assert.match(
            projection.courseAssignment.assignment.contentText,
            content
          );
        };

        const firstProjection = await readProjection();
        const firstCourseVersionId = firstProjection.course.courseVersionId;
        assertProjection(
          firstProjection,
          v1.publishedVersionId,
          firstCourseVersionId,
          /边界版本 v1/
        );

        const updated = await updateAssignment({
          assignmentId: detail.id,
          name: 'Snapshot Boundary Assignment v2',
          contentDoc: doc('边界版本 v2'),
          expectedCurrentVersionId: v1.currentVersionId,
          actorId: TEACHER_ID,
        });
        const v2 = await publishAssignment({
          assignmentId: detail.id,
          expectedCurrentVersionId: updated.currentVersionId,
          actorId: TEACHER_ID,
        });

        // Publishing the assignment alone must not rewrite the old course snapshot.
        assertProjection(
          await readProjection(firstCourseVersionId),
          v1.publishedVersionId,
          firstCourseVersionId,
          /边界版本 v1/
        );

        await publishCourse({
          courseId: COURSE_ID,
          expectedDraftVersion: 1,
          actorId: TEACHER_ID,
        });
        const latestProjection = await readProjection();
        assertProjection(
          latestProjection,
          v2.publishedVersionId,
          latestProjection.course.courseVersionId,
          /边界版本 v2/
        );
        assert.equal(
          latestProjection.courseAssignment.lessonId,
          LESSON_ID,
          'course projection must choose the unlocked lesson before deduplication'
        );
        assert.equal(
          latestProjection.direct.lessonId,
          LESSON_ID,
          'direct projection without lessonId must choose the first accessible binding'
        );
        await assert.rejects(
          () =>
            getLearnerAssignmentSummary({
              assignmentId: detail.id,
              userId: LEARNER_ID,
              courseVersionId: latestProjection.course.courseVersionId,
              lessonId: PUBLISH_LESSON_ID,
            }),
          (error) => error.code === 'LESSON_LOCKED'
        );
        const exactLessonProjection = await getLearnerAssignmentSummary({
          assignmentId: detail.id,
          userId: LEARNER_ID,
          courseVersionId: latestProjection.course.courseVersionId,
          lessonId: LESSON_ID,
        });
        assert.equal(exactLessonProjection.lessonId, LESSON_ID);
        assert.equal(exactLessonProjection.isCurrentCourseVersion, true);

        const oldProjection = await getLearnerAssignmentSummary({
          assignmentId: detail.id,
          userId: LEARNER_ID,
          courseVersionId: firstCourseVersionId,
          lessonId: LESSON_ID,
        });
        assert.equal(oldProjection.isCurrentCourseVersion, false);
        await assert.rejects(
          () =>
            createSubmission({
              assignmentId: detail.id,
              userId: LEARNER_ID,
              courseVersionId: firstCourseVersionId,
              lessonId: LESSON_ID,
              contentDoc: doc('历史快照不得产生新提交'),
              documentSchemaVersion: 1,
              expectedAssignmentVersionId: v1.publishedVersionId,
            }),
          (error) => error.code === 'COURSE_VERSION_CHANGED'
        );

        const database = db();
        const [courseRow] = await database
          .select({ publishedVersionId: schema.course.publishedVersionId })
          .from(schema.course)
          .where(eq(schema.course.id, COURSE_ID))
          .limit(1);
        const [versionRow] = await database
          .select({
            id: schema.courseVersion.id,
            snapshotJson: schema.courseVersion.snapshotJson,
          })
          .from(schema.courseVersion)
          .where(eq(schema.courseVersion.id, courseRow.publishedVersionId))
          .limit(1);
        const originalSnapshot = JSON.parse(
          JSON.stringify(versionRow.snapshotJson)
        );
        const updateSnapshot = (snapshotJson) =>
          database
            .update(schema.courseVersion)
            .set({ snapshotJson })
            .where(eq(schema.courseVersion.id, versionRow.id));
        const assertSnapshotInvalid = async () => {
          await assert.rejects(
            () => getLearnerCourse(LEARNER_ID, COURSE_ID),
            (error) => error.code === 'COURSE_SNAPSHOT_INVALID'
          );
          await assert.rejects(
            () => getLearnerLesson(LEARNER_ID, LESSON_ID),
            (error) => error.code === 'COURSE_SNAPSHOT_INVALID'
          );
          await assert.rejects(
            () =>
              getLearnerAssignmentSummary({
                assignmentId: detail.id,
                userId: LEARNER_ID,
              }),
            (error) => error.code === 'COURSE_SNAPSHOT_INVALID'
          );
          await assert.rejects(
            () =>
              listLearnerCourseAssignments({
                courseId: COURSE_ID,
                userId: LEARNER_ID,
              }),
            (error) => error.code === 'COURSE_SNAPSHOT_INVALID'
          );
        };

        const inconsistentBindingSnapshot = JSON.parse(
          JSON.stringify(originalSnapshot)
        );
        const repeatedBindings = inconsistentBindingSnapshot.chapters
          .flatMap((chapter) => chapter.lessons)
          .flatMap((lesson) => lesson.assignments)
          .filter((binding) => binding.assignmentId === detail.id);
        assert.equal(repeatedBindings.length, 2);
        repeatedBindings[1].assignmentVersionId = v1.publishedVersionId;
        await updateSnapshot(inconsistentBindingSnapshot);
        await assertSnapshotInvalid();
        await updateSnapshot(originalSnapshot);

        const [firstVersionRow] = await database
          .select({ snapshotJson: schema.courseVersion.snapshotJson })
          .from(schema.courseVersion)
          .where(eq(schema.courseVersion.id, firstCourseVersionId))
          .limit(1);
        const originalFirstSnapshot = JSON.parse(
          JSON.stringify(firstVersionRow.snapshotJson)
        );
        await database
          .update(schema.courseVersion)
          .set({
            accessPolicy: 'free',
            snapshotJson: { ...originalFirstSnapshot, accessPolicy: 'free' },
          })
          .where(eq(schema.courseVersion.id, firstCourseVersionId));
        try {
          await assert.rejects(
            () =>
              getLearnerCourse(
                TEACHER_ID,
                COURSE_ID,
                new Date(),
                firstCourseVersionId
              ),
            (error) => error.code === 'COURSE_ACCESS_REQUIRED'
          );
          await assert.rejects(
            () =>
              getLearnerAssignmentSummary({
                assignmentId: detail.id,
                userId: TEACHER_ID,
                courseVersionId: firstCourseVersionId,
                lessonId: LESSON_ID,
              }),
            (error) => error.code === 'COURSE_ACCESS_REQUIRED'
          );
        } finally {
          await database
            .update(schema.courseVersion)
            .set({
              accessPolicy: originalFirstSnapshot.accessPolicy,
              snapshotJson: originalFirstSnapshot,
            })
            .where(eq(schema.courseVersion.id, firstCourseVersionId));
        }

        const rootCorruptSnapshot = {
          ...originalSnapshot,
          id: `${COURSE_ID}-corrupt`,
        };
        await updateSnapshot(rootCorruptSnapshot);
        await assertSnapshotInvalid();
        await updateSnapshot(originalSnapshot);

        const foreignCourse = await publishCourse({
          courseId: FOREIGN_COURSE_ID,
          expectedDraftVersion: 1,
          actorId: TEACHER_ID,
        });
        await assert.rejects(
          () =>
            getLearnerCourse(
              LEARNER_ID,
              COURSE_ID,
              new Date(),
              foreignCourse.publishedVersionId
            ),
          (error) => error.code === 'COURSE_VERSION_CHANGED'
        );

        const foreignAssignment = await createAssignment({
          courseId: FOREIGN_COURSE_ID,
          name: 'Foreign Snapshot Assignment',
          contentDoc: doc('foreign snapshot content'),
          changeNote: 'foreign snapshot',
          createdBy: TEACHER_ID,
        });
        createdAssignmentIds.push(foreignAssignment.id);

        try {
          const crossCourseSnapshot = JSON.parse(
            JSON.stringify(originalSnapshot)
          );
          const crossCourseBinding = crossCourseSnapshot.chapters
            .flatMap((chapter) => chapter.lessons)
            .flatMap((lesson) => lesson.assignments)
            .find((binding) => binding.assignmentId === detail.id);
          assert.ok(crossCourseBinding);
          crossCourseBinding.assignmentId = foreignAssignment.id;
          crossCourseBinding.assignmentVersionId =
            foreignAssignment.currentVersionId;
          await updateSnapshot(crossCourseSnapshot);
          await assertSnapshotInvalid();

          const crossAssignmentVersionSnapshot = JSON.parse(
            JSON.stringify(originalSnapshot)
          );
          const mismatchedVersionBinding =
            crossAssignmentVersionSnapshot.chapters
              .flatMap((chapter) => chapter.lessons)
              .flatMap((lesson) => lesson.assignments)
              .find((binding) => binding.assignmentId === detail.id);
          assert.ok(mismatchedVersionBinding);
          mismatchedVersionBinding.assignmentVersionId =
            foreignAssignment.currentVersionId;
          await updateSnapshot(crossAssignmentVersionSnapshot);
          await assertSnapshotInvalid();

          await database
            .update(schema.courseVersion)
            .set({ courseId: FOREIGN_COURSE_ID })
            .where(eq(schema.courseVersion.id, versionRow.id));
          await assertSnapshotInvalid();
        } finally {
          await database
            .update(schema.courseVersion)
            .set({
              courseId: COURSE_ID,
              snapshotJson: originalSnapshot,
            })
            .where(eq(schema.courseVersion.id, versionRow.id));
        }

        await updateLessonBinding(LESSON_ID, []);
        await updateLessonBinding(PUBLISH_LESSON_ID, []);
        await publishCourse({
          courseId: COURSE_ID,
          expectedDraftVersion: 1,
          actorId: TEACHER_ID,
        });
        const currentAfterUnbind = await getLearnerCourse(
          LEARNER_ID,
          COURSE_ID
        );
        assert.equal(
          currentAfterUnbind.chapters
            .flatMap((chapter) => chapter.lessons)
            .flatMap((lesson) => lesson.assignmentIds ?? [])
            .includes(detail.id),
          false,
          'the latest course snapshot must drop the unbound assignment'
        );
        const currentAssignmentsAfterUnbind =
          await listLearnerCourseAssignments({
            courseId: COURSE_ID,
            userId: LEARNER_ID,
          });
        assert.equal(
          currentAssignmentsAfterUnbind.items.some(
            (item) => item.assignment.id === detail.id
          ),
          false,
          'the current course assignment list must drop the unbound assignment'
        );
        await assert.rejects(
          () =>
            getLearnerAssignmentSummary({
              assignmentId: detail.id,
              userId: LEARNER_ID,
            }),
          (error) => error.code === 'ASSIGNMENT_NOT_FOUND'
        );

        await softDeleteAssignment({
          assignmentId: detail.id,
          actorId: TEACHER_ID,
        });
        assertProjection(
          await readProjection(firstCourseVersionId),
          v1.publishedVersionId,
          firstCourseVersionId,
          /边界版本 v1/
        );
      }
    );
  } finally {
    try {
      await cleanupFixture();
      const database = db();
      const [courses, chapters, lessons, assignments, versions] =
        await Promise.all([
          database
            .select({ id: schema.course.id })
            .from(schema.course)
            .where(inArray(schema.course.id, [COURSE_ID, FOREIGN_COURSE_ID])),
          database
            .select({ id: schema.chapter.id })
            .from(schema.chapter)
            .where(
              inArray(schema.chapter.id, [
                CHAPTER_ID,
                LOCKED_CHAPTER_ID,
                FOREIGN_CHAPTER_ID,
              ])
            ),
          database
            .select({ id: schema.lesson.id })
            .from(schema.lesson)
            .where(
              inArray(schema.lesson.id, [
                LESSON_ID,
                PUBLISH_LESSON_ID,
                FOREIGN_LESSON_ID,
              ])
            ),
          database
            .select({ id: schema.assignment.id })
            .from(schema.assignment)
            .where(inArray(schema.assignment.id, createdAssignmentIds)),
          database
            .select({ id: schema.courseVersion.id })
            .from(schema.courseVersion)
            .where(
              inArray(schema.courseVersion.courseId, [
                COURSE_ID,
                FOREIGN_COURSE_ID,
              ])
            ),
        ]);
      assert.equal(courses.length, 0);
      assert.equal(chapters.length, 0);
      assert.equal(lessons.length, 0);
      assert.equal(assignments.length, 0);
      assert.equal(versions.length, 0);
    } finally {
      await closeDb();
    }
  }
});
