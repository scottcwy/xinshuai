/**
 * Edge test fixture setup — creates users, roles, courses, structure via DB.
 * Idempotent. Usage:
 *   DATABASE_URL=postgres://... DATABASE_PROVIDER=postgres \
 *   EDGE_TEST_BASE_URL=http://localhost:3000 \
 *   tsx tests/backend/edge-fixture-setup.mjs
 */
import crypto from 'node:crypto';

import {
  FIXTURE_PASSWORD as PASSWORD,
  FIXTURE_USERS as USERS,
} from './edge-fixture-config.mjs';

const BASE_URL = (
  process.env.EDGE_TEST_BASE_URL || 'http://localhost:3000'
).replace(/\/$/, '');
async function api(path, options = {}) {
  const headers = new Headers(options.headers || {});
  headers.set('accept', 'application/json');
  if (options.cookie) headers.set('cookie', options.cookie);
  if (options.body && !headers.has('content-type'))
    headers.set('content-type', 'application/json');
  headers.set('origin', BASE_URL);
  const res = await fetch(BASE_URL + path, {
    method: options.method || 'GET',
    headers,
    body: options.body,
    redirect: 'manual',
  });
  const text = await res.text();
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {}
  return { status: res.status, json, text, headers: res.headers };
}

function cookieHeader(res) {
  const values =
    typeof res.headers.getSetCookie === 'function'
      ? res.headers.getSetCookie()
      : [res.headers.get('set-cookie') || ''];
  return values
    .map((v) => v.split(';', 1)[0].trim())
    .filter(Boolean)
    .join('; ');
}

async function main() {
  console.log('=== Edge test fixture setup ===');
  console.log('BASE_URL:', BASE_URL);
  console.log('PASSWORD:', PASSWORD);

  const { db } = await import('../../src/core/db/index.ts');
  const schema = await import('../../src/config/db/schema.ts');
  const { eq, and, inArray, sql } = await import('drizzle-orm');
  const database = db();

  // ── 1. Ensure users ──────────────────────────────────────────────────────
  console.log('\n[1/7] Ensuring users...');
  const sessions = {};
  for (const [key, { email, name }] of Object.entries(USERS)) {
    let r = await api('/api/auth/sign-in/email', {
      method: 'POST',
      body: JSON.stringify({ email, password: PASSWORD }),
    });
    if (r.status === 200) {
      sessions[key] = { cookie: cookieHeader(r), userId: r.json?.user?.id };
      console.log(`  ok ${key}: ${email}`);
      continue;
    }
    r = await api('/api/auth/sign-up/email', {
      method: 'POST',
      body: JSON.stringify({ email, password: PASSWORD, name }),
    });
    if (r.status !== 200)
      throw new Error(`sign-up failed for ${key}: ${r.status} ${r.text}`);
    const userId = r.json?.user?.id;
    await database
      .update(schema.user)
      .set({ emailVerified: true })
      .where(eq(schema.user.id, userId));
    r = await api('/api/auth/sign-in/email', {
      method: 'POST',
      body: JSON.stringify({ email, password: PASSWORD }),
    });
    if (r.status !== 200)
      throw new Error(`sign-in failed for ${key}: ${r.status} ${r.text}`);
    sessions[key] = { cookie: cookieHeader(r), userId };
    console.log(`  + created ${key}: ${email} (${userId})`);
  }

  // ── 2. Assign roles ──────────────────────────────────────────────────────
  console.log('\n[2/7] Assigning roles...');
  const roles = await database
    .select({ id: schema.role.id, name: schema.role.name })
    .from(schema.role);
  const adminRoleId = roles.find((r) => r.name === 'admin')?.id;
  const teacherRoleId = roles.find((r) => r.name === 'teacher')?.id;
  if (!adminRoleId || !teacherRoleId)
    throw new Error('admin/teacher roles not found');

  async function assignRole(userId, roleId) {
    const existing = await database
      .select({ id: schema.userRole.id })
      .from(schema.userRole)
      .where(
        and(
          eq(schema.userRole.userId, userId),
          eq(schema.userRole.roleId, roleId)
        )
      );
    if (!existing.length) {
      await database.insert(schema.userRole).values({
        id: crypto.randomUUID(),
        userId,
        roleId,
        assignedBy: sessions.admin.userId,
      });
      console.log(`  + role assigned: ${userId.slice(0, 8)}...`);
    }
  }
  await assignRole(sessions.admin.userId, adminRoleId);
  await assignRole(sessions.admin2.userId, adminRoleId);
  await assignRole(sessions.teacherA.userId, teacherRoleId);
  await assignRole(sessions.teacherB.userId, teacherRoleId);

  // Re-sign-in admin to pick up role
  let r = await api('/api/auth/sign-in/email', {
    method: 'POST',
    body: JSON.stringify({ email: USERS.admin.email, password: PASSWORD }),
  });
  sessions.admin.cookie = cookieHeader(r);

  // ── 3. Create courses via DB ─────────────────────────────────────────────
  console.log('\n[3/7] Creating courses...');
  async function ensureCourse(title) {
    const existing = await database
      .select({ id: schema.course.id })
      .from(schema.course)
      .where(
        and(
          eq(schema.course.title, title),
          sql`${schema.course.deletedAt} IS NULL`
        )
      );
    if (existing.length) {
      console.log(`  ok ${title} (${existing[0].id})`);
      return existing[0].id;
    }
    const id = crypto.randomUUID();
    await database.insert(schema.course).values({
      id,
      title,
      description: 'Edge test course',
      accessPolicy: 'restricted',
      priceCents: 9900,
      isPublished: true,
      draftVersion: 1,
      publishedAt: new Date(),
      createdBy: sessions.admin.userId,
    });
    console.log(`  + created ${title} (${id})`);
    return id;
  }
  const courseAId = await ensureCourse('Edge Course A (Isolation)');
  const courseBId = await ensureCourse('Edge Course B (Isolation)');

  // ── 4. Bind teachers ─────────────────────────────────────────────────────
  console.log('\n[4/7] Binding teachers...');
  async function bindTeacher(courseId, teacherUserId, label) {
    const existing = await database
      .select({ id: schema.courseTeacher.id })
      .from(schema.courseTeacher)
      .where(
        and(
          eq(schema.courseTeacher.courseId, courseId),
          eq(schema.courseTeacher.teacherUserId, teacherUserId)
        )
      );
    if (!existing.length) {
      await database.insert(schema.courseTeacher).values({
        id: crypto.randomUUID(),
        courseId,
        teacherUserId,
        assignedBy: sessions.admin.userId,
      });
      console.log(`  + ${label}`);
    } else console.log(`  ok ${label}`);
  }
  await bindTeacher(courseAId, sessions.teacherA.userId, 'teacherA -> courseA');
  await bindTeacher(courseBId, sessions.teacherB.userId, 'teacherB -> courseB');

  // ── 5. Create chapters, lessons, assignments via DB ──────────────────────
  console.log('\n[5/7] Creating course structure...');
  async function ensureRow(table, whereCond, values, label) {
    const existing = await database
      .select({ id: table.id })
      .from(table)
      .where(whereCond);
    if (existing.length) return existing[0].id;
    const id = crypto.randomUUID();
    await database.insert(table).values({ id, ...values });
    console.log(`  + ${label} (${id.slice(0, 8)}...)`);
    return id;
  }

  const chapterAId = await ensureRow(
    schema.chapter,
    and(
      eq(schema.chapter.courseId, courseAId),
      eq(schema.chapter.title, 'Edge Chapter A'),
      sql`${schema.chapter.deletedAt} IS NULL`
    ),
    { courseId: courseAId, title: 'Edge Chapter A', sortOrder: 0 },
    'chapterA'
  );
  const chapterBId = await ensureRow(
    schema.chapter,
    and(
      eq(schema.chapter.courseId, courseBId),
      eq(schema.chapter.title, 'Edge Chapter B'),
      sql`${schema.chapter.deletedAt} IS NULL`
    ),
    { courseId: courseBId, title: 'Edge Chapter B', sortOrder: 0 },
    'chapterB'
  );

  const assignmentAId = await ensureRow(
    schema.assignment,
    and(
      eq(schema.assignment.courseId, courseAId),
      eq(schema.assignment.name, 'Edge Assignment A'),
      sql`${schema.assignment.deletedAt} IS NULL`
    ),
    {
      courseId: courseAId,
      name: 'Edge Assignment A',
      contentHtml: '<p>Edge test</p>',
      contentText: 'Edge test',
      maxAttempts: 1,
      createdBy: sessions.admin.userId,
    },
    'assignmentA'
  );
  const assignmentBId = await ensureRow(
    schema.assignment,
    and(
      eq(schema.assignment.courseId, courseBId),
      eq(schema.assignment.name, 'Edge Assignment B'),
      sql`${schema.assignment.deletedAt} IS NULL`
    ),
    {
      courseId: courseBId,
      name: 'Edge Assignment B',
      contentHtml: '<p>Edge test</p>',
      contentText: 'Edge test',
      maxAttempts: 1,
      createdBy: sessions.admin.userId,
    },
    'assignmentB'
  );

  const lessonAId = await ensureRow(
    schema.lesson,
    and(
      eq(schema.lesson.chapterId, chapterAId),
      eq(schema.lesson.title, 'Edge Lesson A'),
      sql`${schema.lesson.deletedAt} IS NULL`
    ),
    { chapterId: chapterAId, title: 'Edge Lesson A', sortOrder: 0 },
    'lessonA'
  );
  const lessonBId = await ensureRow(
    schema.lesson,
    and(
      eq(schema.lesson.chapterId, chapterBId),
      eq(schema.lesson.title, 'Edge Lesson B'),
      sql`${schema.lesson.deletedAt} IS NULL`
    ),
    { chapterId: chapterBId, title: 'Edge Lesson B', sortOrder: 0 },
    'lessonB'
  );

  async function ensurePublishedAssignment(assignmentId, lessonId, label) {
    const [binding] = await database
      .select({ assignmentId: schema.lessonAssignment.assignmentId })
      .from(schema.lessonAssignment)
      .where(
        and(
          eq(schema.lessonAssignment.lessonId, lessonId),
          eq(schema.lessonAssignment.assignmentId, assignmentId)
        )
      )
      .limit(1);
    if (!binding) {
      await database.insert(schema.lessonAssignment).values({
        lessonId,
        assignmentId,
        sortOrder: 0,
        createdBy: sessions.admin.userId,
      });
    }

    const [target] = await database
      .select({
        currentVersionId: schema.assignment.currentVersionId,
        publishedVersionId: schema.assignment.publishedVersionId,
      })
      .from(schema.assignment)
      .where(eq(schema.assignment.id, assignmentId))
      .limit(1);
    let versionId = target?.currentVersionId;
    if (!versionId) {
      versionId = crypto.randomUUID();
      await database.insert(schema.assignmentVersion).values({
        id: versionId,
        assignmentId,
        versionNo: 1,
        name: label,
        contentDoc: {
          type: 'doc',
          content: [
            {
              type: 'paragraph',
              content: [{ type: 'text', text: 'Edge test assignment' }],
            },
          ],
        },
        documentSchemaVersion: 1,
        changeNote: 'edge fixture',
        createdBy: sessions.admin.userId,
      });
    }
    await database
      .update(schema.assignment)
      .set({
        currentVersionId: versionId,
        publishedVersionId: versionId,
        contentHtml: '<p>Edge test assignment</p>',
        contentText: 'Edge test assignment',
        maxAttempts: 1,
      })
      .where(eq(schema.assignment.id, assignmentId));
  }

  await ensurePublishedAssignment(
    assignmentAId,
    lessonAId,
    'Edge Assignment A'
  );
  await ensurePublishedAssignment(
    assignmentBId,
    lessonBId,
    'Edge Assignment B'
  );

  await database
    .update(schema.course)
    .set({ excerpt: 'Edge test course' })
    .where(inArray(schema.course.id, [courseAId, courseBId]));
  const { publishCourse } =
    await import('../../src/modules/courses/content-service.ts');
  for (const courseId of [courseAId, courseBId]) {
    const [target] = await database
      .select({
        draftVersion: schema.course.draftVersion,
        publishedVersionId: schema.course.publishedVersionId,
      })
      .from(schema.course)
      .where(eq(schema.course.id, courseId))
      .limit(1);
    if (!target?.publishedVersionId) {
      await publishCourse({
        courseId,
        expectedDraftVersion: target?.draftVersion,
        actorId: sessions.admin.userId,
      });
      console.log(`  + published course snapshot ${courseId.slice(0, 8)}...`);
    }
  }

  const fixtureSubmissionRows = await database
    .select({ id: schema.submission.id })
    .from(schema.submission)
    .where(
      and(
        eq(schema.submission.userId, sessions.learner.userId),
        inArray(schema.submission.assignmentId, [assignmentAId, assignmentBId])
      )
    );
  const fixtureSubmissionIds = fixtureSubmissionRows.map((row) => row.id);
  if (fixtureSubmissionIds.length) {
    await database
      .delete(schema.submissionReview)
      .where(
        inArray(schema.submissionReview.submissionId, fixtureSubmissionIds)
      );
    await database
      .delete(schema.submissionAttachment)
      .where(
        inArray(schema.submissionAttachment.submissionId, fixtureSubmissionIds)
      );
    await database
      .delete(schema.submission)
      .where(inArray(schema.submission.id, fixtureSubmissionIds));
    console.log(
      `  - cleared ${fixtureSubmissionIds.length} fixture submissions`
    );
  }

  // ── 6. Grant learner access ──────────────────────────────────────────────
  console.log('\n[6/7] Granting learner access...');
  for (const [label, courseId] of [
    ['A', courseAId],
    ['B', courseBId],
  ]) {
    const existing = await database
      .select({ id: schema.courseAccessGrant.id })
      .from(schema.courseAccessGrant)
      .where(
        and(
          eq(schema.courseAccessGrant.userId, sessions.learner.userId),
          eq(schema.courseAccessGrant.courseId, courseId),
          eq(schema.courseAccessGrant.sourceType, 'manual'),
          sql`${schema.courseAccessGrant.revokedAt} IS NULL`
        )
      );
    if (!existing.length) {
      const now = new Date();
      const expires = new Date(now.getTime() + 365 * 24 * 60 * 60 * 1000);
      await database.insert(schema.courseAccessGrant).values({
        id: crypto.randomUUID(),
        userId: sessions.learner.userId,
        courseId,
        sourceType: 'manual',
        startsAt: now,
        expiresAt: expires,
        grantedBy: sessions.admin.userId,
        reason: 'edge fixture',
      });
      console.log(`  + granted learner access to course${label}`);
    } else console.log(`  ok learner has access to course${label}`);
  }

  // ── 7. Verify admin API access ───────────────────────────────────────────
  console.log('\n[7/7] Verifying admin API access...');
  const check = await api('/api/admin/courses?page=1&pageSize=1', {
    cookie: sessions.admin.cookie,
  });
  console.log(`  admin API check: ${check.status}`);

  // ── Output ───────────────────────────────────────────────────────────────
  console.log('\n=== Fixture ready ===');
  console.log(`EDGE_TEST_BASE_URL=${BASE_URL}`);
  console.log(`EDGE_TEST_ADMIN_EMAIL=${USERS.admin.email}`);
  console.log(`EDGE_TEST_ADMIN_PASSWORD=${PASSWORD}`);
  console.log(`EDGE_TEST_ADMIN2_EMAIL=${USERS.admin2.email}`);
  console.log(`EDGE_TEST_ADMIN2_PASSWORD=${PASSWORD}`);
  console.log(`EDGE_TEST_TEACHER_A_EMAIL=${USERS.teacherA.email}`);
  console.log(`EDGE_TEST_TEACHER_A_PASSWORD=${PASSWORD}`);
  console.log(`EDGE_TEST_TEACHER_B_EMAIL=${USERS.teacherB.email}`);
  console.log(`EDGE_TEST_TEACHER_B_PASSWORD=${PASSWORD}`);
  console.log(`EDGE_TEST_LEARNER_EMAIL=${USERS.learner.email}`);
  console.log(`EDGE_TEST_LEARNER_PASSWORD=${PASSWORD}`);
  console.log(`\nFixture IDs:`);
  console.log(`  courseA=${courseAId} courseB=${courseBId}`);
  console.log(`  chapterA=${chapterAId} chapterB=${chapterBId}`);
  console.log(`  lessonA=${lessonAId} lessonB=${lessonBId}`);
  console.log(`  assignmentA=${assignmentAId} assignmentB=${assignmentBId}`);

  process.exit(0);
}

main().catch((err) => {
  console.error('FATAL:', err);
  process.exit(1);
});
