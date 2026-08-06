/**
 * Self-contained edge fixture for assignment workflow behavior tests.
 * Seeds users, roles, courses, structure, published snapshots, access grants
 * and sessions directly through the real database — no HTTP sign-in (the
 * app's sign-in path is environment-sensitive and unrelated to this task).
 */
import { and, eq, inArray, isNull } from 'drizzle-orm';

/**
 * better-auth signed session cookie: `token.<base64 hmac-sha256(secret, token)>`
 * with the value URL-encoded, matching what the server issues and expects.
 */
export async function sessionCookie(token) {
  const { createHmac } = await import('node:crypto');
  const secret = process.env.AUTH_SECRET;
  if (!secret) throw new Error('AUTH_SECRET is required for edge sessions');
  const signature = createHmac('sha256', secret).update(token).digest('base64');
  return `better-auth.session_token=${encodeURIComponent(`${token}.${signature}`)}`;
}

// Reset-once guard for learner submissions (fixture is called per test).
let fixtureResetDone = false;

export async function ensureAssignmentFixture() {
  const { db } = await import('../../src/core/db/index.ts');
  const schema = await import('../../src/config/db/schema.ts');
  const { getUuid } = await import('../../src/lib/hash.ts');
  const database = db();
  const now = new Date();

  async function ensureUser(email, name) {
    const [existing] = await database
      .select({ id: schema.user.id })
      .from(schema.user)
      .where(eq(schema.user.email, email))
      .limit(1);
    if (existing) return existing.id;
    const id = getUuid();
    await database.insert(schema.user).values({
      id,
      name,
      email,
      emailVerified: true,
      isActive: true,
      image: null,
      createdAt: now,
      updatedAt: now,
      utmSource: '',
      ip: '',
      locale: '',
    });
    return id;
  }

  const adminId = await ensureUser('edge-admin@fixture.test', 'Edge Admin');
  const teacherAId = await ensureUser(
    'edge-teacher-a@fixture.test',
    'Edge Teacher A'
  );
  const teacherBId = await ensureUser(
    'edge-teacher-b@fixture.test',
    'Edge Teacher B'
  );
  const learnerId = await ensureUser(
    'edge-learner@fixture.test',
    'Edge Learner'
  );

  const roles = await database
    .select({ id: schema.role.id, name: schema.role.name })
    .from(schema.role);
  const adminRoleId = roles.find((r) => r.name === 'admin')?.id;
  const teacherRoleId = roles.find((r) => r.name === 'teacher')?.id;
  if (!adminRoleId || !teacherRoleId) {
    throw new Error('admin/teacher roles not seeded; run pnpm rbac:init first');
  }
  async function assignRole(userId, roleId) {
    const [existing] = await database
      .select({ id: schema.userRole.id })
      .from(schema.userRole)
      .where(
        and(
          eq(schema.userRole.userId, userId),
          eq(schema.userRole.roleId, roleId)
        )
      )
      .limit(1);
    if (!existing) {
      await database.insert(schema.userRole).values({
        id: getUuid(),
        userId,
        roleId,
        expiresAt: null,
      });
    }
  }
  await assignRole(adminId, adminRoleId);
  await assignRole(teacherAId, teacherRoleId);
  await assignRole(teacherBId, teacherRoleId);

  async function ensureCourse(title) {
    const [existing] = await database
      .select({ id: schema.course.id })
      .from(schema.course)
      .where(
        and(eq(schema.course.title, title), isNull(schema.course.deletedAt))
      )
      .limit(1);
    if (existing) {
      await database
        .update(schema.course)
        .set({ excerpt: 'Edge test course' })
        .where(eq(schema.course.id, existing.id));
      return existing.id;
    }
    const id = getUuid();
    await database.insert(schema.course).values({
      id,
      title,
      category: '',
      excerpt: 'Edge test course',
      contentHtml: '',
      coverAssetId: null,
      accessPolicy: 'restricted',
      accessDays: null,
      isPublished: true,
      draftVersion: 1,
      publishedVersionId: null,
      publishedAt: null,
      sortOrder: 0,
      createdBy: adminId,
      createdAt: now,
      updatedAt: now,
      deletedAt: null,
    });
    return id;
  }

  const courseAId = await ensureCourse('Edge Course A (Isolation)');
  const courseBId = await ensureCourse('Edge Course B (Isolation)');

  async function bindTeacher(courseId, teacherUserId) {
    const [existing] = await database
      .select({ id: schema.courseTeacher.id })
      .from(schema.courseTeacher)
      .where(
        and(
          eq(schema.courseTeacher.courseId, courseId),
          eq(schema.courseTeacher.teacherUserId, teacherUserId)
        )
      )
      .limit(1);
    if (!existing) {
      await database.insert(schema.courseTeacher).values({
        id: getUuid(),
        courseId,
        teacherUserId,
        assignedBy: adminId,
        createdAt: now,
      });
    }
  }
  await bindTeacher(courseAId, teacherAId);
  await bindTeacher(courseBId, teacherBId);

  async function ensureStructure(courseId, label) {
    let chapterId;
    const [chapter] = await database
      .select({ id: schema.chapter.id })
      .from(schema.chapter)
      .where(
        and(
          eq(schema.chapter.courseId, courseId),
          eq(schema.chapter.title, `Edge Chapter ${label}`),
          isNull(schema.chapter.deletedAt)
        )
      )
      .limit(1);
    if (chapter) chapterId = chapter.id;
    else {
      chapterId = getUuid();
      await database.insert(schema.chapter).values({
        id: chapterId,
        courseId,
        title: `Edge Chapter ${label}`,
        sortOrder: 0,
        createdBy: adminId,
        deletedAt: null,
      });
    }
    let lessonId;
    const [lesson] = await database
      .select({ id: schema.lesson.id })
      .from(schema.lesson)
      .where(
        and(
          eq(schema.lesson.chapterId, chapterId),
          eq(schema.lesson.title, `Edge Lesson ${label}`),
          isNull(schema.lesson.deletedAt)
        )
      )
      .limit(1);
    if (lesson) lessonId = lesson.id;
    else {
      lessonId = getUuid();
      await database.insert(schema.lesson).values({
        id: lessonId,
        chapterId,
        title: `Edge Lesson ${label}`,
        description: '',
        videoAssetId: null,
        assignmentId: null,
        isRequired: true,
        sortOrder: 0,
        createdBy: adminId,
        deletedAt: null,
      });
    }

    let assignmentId;
    const [assignment] = await database
      .select({ id: schema.assignment.id })
      .from(schema.assignment)
      .where(
        and(
          eq(schema.assignment.courseId, courseId),
          eq(schema.assignment.name, `Edge Assignment ${label}`),
          isNull(schema.assignment.deletedAt)
        )
      )
      .limit(1);
    if (assignment) assignmentId = assignment.id;
    else {
      assignmentId = getUuid();
      await database.insert(schema.assignment).values({
        id: assignmentId,
        courseId,
        name: `Edge Assignment ${label}`,
        contentHtml: '<p>Edge test</p>',
        contentText: 'Edge test',
        currentVersionId: null,
        publishedVersionId: null,
        availableFrom: null,
        dueAt: null,
        maxAttempts: 1,
        createdBy: adminId,
        createdAt: now,
        updatedAt: now,
        deletedAt: null,
      });
    }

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
        createdBy: adminId,
        createdAt: now,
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
      versionId = getUuid();
      await database.insert(schema.assignmentVersion).values({
        id: versionId,
        assignmentId,
        versionNo: 1,
        name: `Edge Assignment ${label}`,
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
        createdBy: adminId,
        createdAt: now,
      });
    }
    if (!target?.publishedVersionId) {
      await database
        .update(schema.assignment)
        .set({
          currentVersionId: versionId,
          publishedVersionId: versionId,
          contentHtml: '<p>Edge test assignment</p>',
          contentText: 'Edge test assignment',
        })
        .where(eq(schema.assignment.id, assignmentId));
    }
    return { assignmentId, lessonId };
  }

  const { assignmentId: assignmentAId } = await ensureStructure(courseAId, 'A');
  const { assignmentId: assignmentBId } = await ensureStructure(courseBId, 'B');

  // Publish course snapshots so the learner reading path can resolve.
  const { publishCourse } =
    await import('../../src/modules/courses/content-service.ts');
  for (const courseId of [courseAId, courseBId]) {
    const [target] = await database
      .select({ publishedVersionId: schema.course.publishedVersionId })
      .from(schema.course)
      .where(eq(schema.course.id, courseId))
      .limit(1);
    if (!target?.publishedVersionId) {
      await publishCourse({
        courseId,
        expectedDraftVersion: 1,
        actorId: adminId,
      });
    }
  }

  // Reset learner submissions so reruns start from a clean state
  // (maxAttempts is 1 for both fixture assignments). Reset only once per
  // process so multiple tests can build on each other's submissions.
  if (!fixtureResetDone) {
    fixtureResetDone = true;
    const learnerSubmissions = await database
      .select({ id: schema.submission.id })
      .from(schema.submission)
      .where(
        and(
          eq(schema.submission.userId, learnerId),
          inArray(schema.submission.assignmentId, [
            assignmentAId,
            assignmentBId,
          ])
        )
      );
    if (learnerSubmissions.length) {
      const submissionIds = learnerSubmissions.map((row) => row.id);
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
  }

  // Learner access grant for both courses.
  for (const courseId of [courseAId, courseBId]) {
    const [grant] = await database
      .select({ id: schema.courseAccessGrant.id })
      .from(schema.courseAccessGrant)
      .where(
        and(
          eq(schema.courseAccessGrant.courseId, courseId),
          eq(schema.courseAccessGrant.userId, learnerId),
          isNull(schema.courseAccessGrant.revokedAt)
        )
      )
      .limit(1);
    if (!grant) {
      await database.insert(schema.courseAccessGrant).values({
        id: getUuid(),
        courseId,
        userId: learnerId,
        sourceType: 'edge-test',
        sourceId: courseId,
        startsAt: now,
        expiresAt: new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000),
        grantedBy: adminId,
        reason: 'edge fixture',
        revokedAt: null,
        revokedBy: null,
        revokeReason: null,
        createdAt: now,
      });
    }
  }

  async function ensureSession(userId, label) {
    const token = `edge-session-${label}`;
    const [existing] = await database
      .select({ id: schema.session.id })
      .from(schema.session)
      .where(eq(schema.session.token, token))
      .limit(1);
    if (existing) return token;
    await database.insert(schema.session).values({
      id: getUuid(),
      expiresAt: new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000),
      token,
      createdAt: now,
      updatedAt: now,
      ipAddress: '127.0.0.1',
      userAgent: 'edge-test',
      userId,
    });
    return token;
  }

  const adminCookie = await sessionCookie(
    await ensureSession(adminId, 'admin')
  );
  const teacherACookie = await sessionCookie(
    await ensureSession(teacherAId, 'teacher-a')
  );
  const learnerCookie = await sessionCookie(
    await ensureSession(learnerId, 'learner')
  );

  return {
    adminId,
    teacherAId,
    teacherBId,
    learnerId,
    courseAId,
    courseBId,
    assignmentAId,
    assignmentBId,
    adminCookie,
    teacherACookie,
    learnerCookie,
  };
}
