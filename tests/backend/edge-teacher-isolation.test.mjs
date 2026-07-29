/**
 * Phase 1: Teacher object-level permission isolation.
 *
 * Proves that teacherA (bound to courseA) cannot read/write courseB resources,
 * teacherB cannot access courseA, admin can access both, and error responses
 * do not leak resource names, sourceKey, manifestKey, or private URLs.
 *
 * Requires: running server + PostgreSQL + env vars for 3 users.
 */
import assert from 'node:assert/strict';
import test from 'node:test';

import {
  api,
  assertErrorEnvelope,
  assertNoLeak,
  assertSuccessEnvelope,
  BASE_URL,
  concurrentAll,
  getDb,
  getSchema,
  runId,
  signIn,
  skipIfNoServer,
} from './edge-shared.mjs';

const ADMIN_EMAIL =
  process.env.EDGE_TEST_ADMIN_EMAIL ||
  process.env.INTEGRATION_ADMIN_EMAIL ||
  '';
const ADMIN_PASSWORD =
  process.env.EDGE_TEST_ADMIN_PASSWORD ||
  process.env.INTEGRATION_ADMIN_PASSWORD ||
  '';
const TEACHER_A_EMAIL = process.env.EDGE_TEST_TEACHER_A_EMAIL || '';
const TEACHER_A_PASSWORD = process.env.EDGE_TEST_TEACHER_A_PASSWORD || '';
const TEACHER_B_EMAIL = process.env.EDGE_TEST_TEACHER_B_EMAIL || '';
const TEACHER_B_PASSWORD = process.env.EDGE_TEST_TEACHER_B_PASSWORD || '';

// Fixture IDs — resolved from DB after setup
let adminCookie = '';
let teacherACookie = '';
let teacherBCookie = '';
let courseAId = '';
let courseBId = '';
let chapterAId = '';
let chapterBId = '';
let lessonAId = '';
let lessonBId = '';
let assignmentAId = '';
let assignmentBId = '';
let submissionAId = '';
let submissionBId = '';
let reviewAId = '';
let reviewBId = '';

const hasCredentials =
  ADMIN_EMAIL &&
  ADMIN_PASSWORD &&
  TEACHER_A_EMAIL &&
  TEACHER_A_PASSWORD &&
  TEACHER_B_EMAIL &&
  TEACHER_B_PASSWORD;

test('Phase 1: teacher object-level isolation', async (t) => {
  if (!BASE_URL || !hasCredentials) {
    t.skip('Requires EDGE_TEST_BASE_URL + teacher credentials');
    return;
  }

  // ── setup: sign in all three users ──────────────────────────────────────
  adminCookie = await signIn(ADMIN_EMAIL, ADMIN_PASSWORD);
  teacherACookie = await signIn(TEACHER_A_EMAIL, TEACHER_A_PASSWORD);
  teacherBCookie = await signIn(TEACHER_B_EMAIL, TEACHER_B_PASSWORD);

  // Resolve fixture IDs from the database
  const database = await getDb();
  const schema = await getSchema();
  const { eq, and, inArray, isNull, desc } = await import('drizzle-orm');

  // Find two published restricted courses with teacher bindings
  const courses = await database
    .select({ id: schema.course.id, title: schema.course.title })
    .from(schema.course)
    .where(
      and(
        eq(schema.course.isPublished, true),
        inArray(schema.course.title, [
          'Edge Course A (Isolation)',
          'Edge Course B (Isolation)',
        ]),
        isNull(schema.course.deletedAt)
      )
    );

  const teachers = await database
    .select({
      courseId: schema.courseTeacher.courseId,
      teacherUserId: schema.courseTeacher.teacherUserId,
    })
    .from(schema.courseTeacher);

  // Find courses bound to teacherA and teacherB respectively
  const profileA = await api('/api/me/profile', { cookie: teacherACookie });
  const profileB = await api('/api/me/profile', { cookie: teacherBCookie });
  const teacherAUserId = profileA.json?.data?.id;
  const teacherBUserId = profileB.json?.data?.id;

  const coursesForA = teachers
    .filter((r) => r.teacherUserId === teacherAUserId)
    .map((r) => r.courseId);
  const coursesForB = teachers
    .filter((r) => r.teacherUserId === teacherBUserId)
    .map((r) => r.courseId);

  courseAId =
    courses.find(
      (item) =>
        item.title === 'Edge Course A (Isolation)' &&
        coursesForA.includes(item.id)
    )?.id || '';
  courseBId =
    courses.find(
      (item) =>
        item.title === 'Edge Course B (Isolation)' &&
        coursesForB.includes(item.id)
    )?.id || '';

  if (!courseAId || !courseBId) {
    t.skip('Need at least one course bound to each teacher');
    return;
  }

  // Resolve chapters, lessons, assignments, submissions for each course
  const chaptersA = await database
    .select({ id: schema.chapter.id })
    .from(schema.chapter)
    .where(
      and(
        eq(schema.chapter.courseId, courseAId),
        isNull(schema.chapter.deletedAt)
      )
    )
    .limit(1);
  const chaptersB = await database
    .select({ id: schema.chapter.id })
    .from(schema.chapter)
    .where(
      and(
        eq(schema.chapter.courseId, courseBId),
        isNull(schema.chapter.deletedAt)
      )
    )
    .limit(1);
  chapterAId = chaptersA[0]?.id || '';
  chapterBId = chaptersB[0]?.id || '';

  if (chapterAId) {
    const lessonsA = await database
      .select({ id: schema.lesson.id })
      .from(schema.lesson)
      .where(
        and(
          eq(schema.lesson.chapterId, chapterAId),
          isNull(schema.lesson.deletedAt)
        )
      )
      .limit(1);
    lessonAId = lessonsA[0]?.id || '';
  }
  if (chapterBId) {
    const lessonsB = await database
      .select({ id: schema.lesson.id })
      .from(schema.lesson)
      .where(
        and(
          eq(schema.lesson.chapterId, chapterBId),
          isNull(schema.lesson.deletedAt)
        )
      )
      .limit(1);
    lessonBId = lessonsB[0]?.id || '';
  }

  const assignmentsA = await database
    .select({ id: schema.assignment.id })
    .from(schema.assignment)
    .where(
      and(
        eq(schema.assignment.courseId, courseAId),
        isNull(schema.assignment.deletedAt)
      )
    )
    .limit(1);
  const assignmentsB = await database
    .select({ id: schema.assignment.id })
    .from(schema.assignment)
    .where(
      and(
        eq(schema.assignment.courseId, courseBId),
        isNull(schema.assignment.deletedAt)
      )
    )
    .limit(1);
  assignmentAId = assignmentsA[0]?.id || '';
  assignmentBId = assignmentsB[0]?.id || '';

  if (assignmentAId) {
    const subsA = await database
      .select({ id: schema.submission.id })
      .from(schema.submission)
      .where(eq(schema.submission.assignmentId, assignmentAId))
      .limit(1);
    submissionAId = subsA[0]?.id || '';
  }
  if (assignmentBId) {
    const subsB = await database
      .select({ id: schema.submission.id })
      .from(schema.submission)
      .where(eq(schema.submission.assignmentId, assignmentBId))
      .limit(1);
    submissionBId = subsB[0]?.id || '';
  }

  if (submissionAId) {
    const revsA = await database
      .select({ id: schema.submissionReview.id })
      .from(schema.submissionReview)
      .where(eq(schema.submissionReview.submissionId, submissionAId))
      .limit(1);
    reviewAId = revsA[0]?.id || '';
  }
  if (submissionBId) {
    const revsB = await database
      .select({ id: schema.submissionReview.id })
      .from(schema.submissionReview)
      .where(eq(schema.submissionReview.submissionId, submissionBId))
      .limit(1);
    reviewBId = revsB[0]?.id || '';
  }

  // ── 1. teacherA can access courseA ──────────────────────────────────────
  await t.test('teacherA reads courseA detail successfully', async () => {
    const r = await api('/api/admin/courses/' + courseAId, {
      cookie: teacherACookie,
    });
    assertSuccessEnvelope(r, 'teacherA-courseA-detail');
  });

  await t.test('teacherA reads courseA chapters', async () => {
    const r = await api('/api/admin/courses/' + courseAId + '/chapters', {
      cookie: teacherACookie,
    });
    assertSuccessEnvelope(r, 'teacherA-courseA-chapters');
  });

  await t.test('teacherA reads courseA teachers', async () => {
    const r = await api('/api/admin/courses/' + courseAId + '/teachers', {
      cookie: teacherACookie,
    });
    assertSuccessEnvelope(r, 'teacherA-courseA-teachers');
  });

  if (assignmentAId) {
    await t.test('teacherA reads assignmentA submissions', async () => {
      const r = await api(
        '/api/admin/assignments/' + assignmentAId + '/submissions',
        { cookie: teacherACookie }
      );
      assertSuccessEnvelope(r, 'teacherA-assignmentA-submissions');
    });
  }

  // ── 2. teacherA CANNOT access courseB ───────────────────────────────────
  await t.test('teacherA denied courseB detail', async () => {
    const r = await api('/api/admin/courses/' + courseBId, {
      cookie: teacherACookie,
    });
    const status = r.status;
    assert.ok(
      [401, 403, 404].includes(status),
      'expected 401/403/404, got ' + status
    );
    assertNoLeak(r, 'teacherA-courseB-detail');
  });

  await t.test('teacherA denied courseB chapters', async () => {
    const r = await api('/api/admin/courses/' + courseBId + '/chapters', {
      cookie: teacherACookie,
    });
    assert.ok(
      [401, 403, 404].includes(r.status),
      'expected 401/403/404, got ' + r.status
    );
    assertNoLeak(r, 'teacherA-courseB-chapters');
  });

  if (chapterBId) {
    await t.test('teacherA denied courseB chapter lessons', async () => {
      const r = await api('/api/admin/chapters/' + chapterBId + '/lessons', {
        cookie: teacherACookie,
      });
      assert.ok(
        [401, 403, 404].includes(r.status),
        'expected 401/403/404, got ' + r.status
      );
      assertNoLeak(r, 'teacherA-courseB-lessons');
    });
  }

  if (assignmentBId) {
    await t.test('teacherA denied assignmentB submissions', async () => {
      const r = await api(
        '/api/admin/assignments/' + assignmentBId + '/submissions',
        { cookie: teacherACookie }
      );
      assert.ok(
        [401, 403, 404].includes(r.status),
        'expected 401/403/404, got ' + r.status
      );
      assertNoLeak(r, 'teacherA-assignmentB-submissions');
    });
  }

  if (submissionBId) {
    await t.test('teacherA denied submissionB reviews', async () => {
      const r = await api(
        '/api/admin/submissions/' + submissionBId + '/reviews',
        { cookie: teacherACookie }
      );
      assert.ok(
        [401, 403, 404].includes(r.status),
        'expected 401/403/404, got ' + r.status
      );
      assertNoLeak(r, 'teacherA-submissionB-reviews');
    });

    await t.test('teacherA denied grading submissionB', async () => {
      const r = await api(
        '/api/admin/submissions/' + submissionBId + '/reviews',
        {
          method: 'POST',
          cookie: teacherACookie,
          body: JSON.stringify({ grade: 80, feedback: 'hack' }),
        }
      );
      assert.ok(
        [401, 403, 404].includes(r.status),
        'expected 401/403/404, got ' + r.status
      );
      assertNoLeak(r, 'teacherA-grade-submissionB');
    });
  }

  if (reviewBId) {
    await t.test('teacherA denied invalidating reviewB', async () => {
      const r = await api('/api/admin/reviews/' + reviewBId + '/invalidate', {
        method: 'POST',
        cookie: teacherACookie,
        body: JSON.stringify({ reason: 'hack' }),
      });
      assert.ok(
        [401, 403, 404].includes(r.status),
        'expected 401/403/404, got ' + r.status
      );
      assertNoLeak(r, 'teacherA-invalidate-reviewB');
    });
  }

  // ── 3. teacherB CANNOT access courseA ───────────────────────────────────
  await t.test('teacherB denied courseA detail', async () => {
    const r = await api('/api/admin/courses/' + courseAId, {
      cookie: teacherBCookie,
    });
    assert.ok(
      [401, 403, 404].includes(r.status),
      'expected 401/403/404, got ' + r.status
    );
    assertNoLeak(r, 'teacherB-courseA-detail');
  });

  if (assignmentAId) {
    await t.test('teacherB denied assignmentA submissions', async () => {
      const r = await api(
        '/api/admin/assignments/' + assignmentAId + '/submissions',
        { cookie: teacherBCookie }
      );
      assert.ok(
        [401, 403, 404].includes(r.status),
        'expected 401/403/404, got ' + r.status
      );
      assertNoLeak(r, 'teacherB-assignmentA-submissions');
    });
  }

  // ── 4. admin CAN access both courses ────────────────────────────────────
  await t.test('admin reads courseA detail', async () => {
    const r = await api('/api/admin/courses/' + courseAId, {
      cookie: adminCookie,
    });
    assertSuccessEnvelope(r, 'admin-courseA-detail');
  });

  await t.test('admin reads courseB detail', async () => {
    const r = await api('/api/admin/courses/' + courseBId, {
      cookie: adminCookie,
    });
    assertSuccessEnvelope(r, 'admin-courseB-detail');
  });

  if (assignmentAId) {
    await t.test('admin reads assignmentA submissions', async () => {
      const r = await api(
        '/api/admin/assignments/' + assignmentAId + '/submissions',
        { cookie: adminCookie }
      );
      assertSuccessEnvelope(r, 'admin-assignmentA-submissions');
    });
  }
  if (assignmentBId) {
    await t.test('admin reads assignmentB submissions', async () => {
      const r = await api(
        '/api/admin/assignments/' + assignmentBId + '/submissions',
        { cookie: adminCookie }
      );
      assertSuccessEnvelope(r, 'admin-assignmentB-submissions');
    });
  }

  // ── 5. learner progress isolation ───────────────────────────────────────
  await t.test('teacherA denied courseB learner progress', async () => {
    const r = await api('/api/admin/courses/' + courseBId + '/access-grants', {
      cookie: teacherACookie,
    });
    assert.ok(
      [401, 403, 404].includes(r.status),
      'expected 401/403/404, got ' + r.status
    );
    assertNoLeak(r, 'teacherA-courseB-grants');
  });

  // ── 6. playback token isolation ─────────────────────────────────────────
  if (lessonBId) {
    await t.test('teacherA denied courseB lesson playback token', async () => {
      const r = await api('/api/me/lessons/' + lessonBId + '/playback-token', {
        method: 'POST',
        cookie: teacherACookie,
      });
      // Teacher is not a learner of courseB — should be denied
      assert.ok(
        [401, 403, 404, 409].includes(r.status),
        'expected denial, got ' + r.status
      );
      assertNoLeak(r, 'teacherA-courseB-playback');
    });
  }

  // ── 7. write isolation: teacherA cannot mutate courseB ──────────────────
  await t.test('teacherA cannot create chapter in courseB', async () => {
    const r = await api('/api/admin/courses/' + courseBId + '/chapters', {
      method: 'POST',
      cookie: teacherACookie,
      body: JSON.stringify({ title: 'hacked chapter' }),
    });
    assert.ok(
      [401, 403, 404].includes(r.status),
      'expected 401/403/404, got ' + r.status
    );
    assertNoLeak(r, 'teacherA-create-chapter-courseB');
  });

  if (chapterBId) {
    await t.test('teacherA cannot update courseB chapter', async () => {
      const r = await api('/api/admin/chapters/' + chapterBId, {
        method: 'PATCH',
        cookie: teacherACookie,
        body: JSON.stringify({ title: 'hacked' }),
      });
      assert.ok(
        [401, 403, 404, 405].includes(r.status),
        'expected denial, got ' + r.status
      );
      assertNoLeak(r, 'teacherA-update-chapter-courseB');
    });
  }

  // ── 8. concurrent cross-course access attempts ──────────────────────────
  await t.test('concurrent cross-course reads all denied', async () => {
    const paths = [
      '/api/admin/courses/' + courseBId,
      '/api/admin/courses/' + courseBId + '/chapters',
      '/api/admin/courses/' + courseBId + '/teachers',
      '/api/admin/courses/' + courseBId + '/access-grants',
    ];
    const results = await concurrentAll(
      paths.map((p) => () => api(p, { cookie: teacherACookie }))
    );
    for (let i = 0; i < results.length; i++) {
      const r = results[i];
      assert.ok(r.ok, 'request should not throw');
      assert.ok(
        [401, 403, 404].includes(r.value.status),
        paths[i] + ' expected denial, got ' + r.value.status
      );
      assertNoLeak(r.value, 'concurrent-' + paths[i]);
    }
  });

  // ── 9. record actual status codes ───────────────────────────────────────
  await t.test(
    'status code audit: record actual codes per endpoint',
    async () => {
      const audit = {};
      const endpoints = [
        ['courseB-detail', '/api/admin/courses/' + courseBId],
        ['courseB-chapters', '/api/admin/courses/' + courseBId + '/chapters'],
        ['courseB-teachers', '/api/admin/courses/' + courseBId + '/teachers'],
        [
          'courseB-grants',
          '/api/admin/courses/' + courseBId + '/access-grants',
        ],
      ];
      if (assignmentBId)
        endpoints.push([
          'assignmentB-subs',
          '/api/admin/assignments/' + assignmentBId + '/submissions',
        ]);
      if (submissionBId)
        endpoints.push([
          'submissionB-reviews',
          '/api/admin/submissions/' + submissionBId + '/reviews',
        ]);

      for (const [label, path] of endpoints) {
        const r = await api(path, { cookie: teacherACookie });
        audit[label] = r.status;
      }
      // Log for the final report
      console.log('[Phase1 status audit]', JSON.stringify(audit, null, 2));
      // All must be denial codes
      for (const [label, status] of Object.entries(audit)) {
        assert.ok(
          [401, 403, 404].includes(status),
          label + ' returned ' + status
        );
      }
    }
  );
});
