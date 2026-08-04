import { and, asc, eq, inArray, isNull, max } from 'drizzle-orm';

import {
  assignment,
  auditLog,
  chapter,
  course,
  courseTeacher,
  courseVersion,
  lesson,
  lessonAssignment,
} from '@/config/db/schema';
import { parseUnlockDay } from '@/lib/course-unlock';
import { getUuid } from '@/lib/hash';

export type CourseLifecycleAuditContext = {
  ip?: string | null;
  userAgent?: string | null;
};

export type PublishedAssignmentBinding = {
  assignmentId: string;
  assignmentVersionId: string;
  sortOrder: number;
  availableFrom: string | null;
  dueAt: string | null;
  maxAttempts: number | null;
};

export type PublishedLesson = {
  id: string;
  chapterId: string;
  title: string;
  description: string | null;
  videoAssetId: string | null;
  isRequired: boolean;
  sortOrder: number;
  assignments: PublishedAssignmentBinding[];
};

export type PublishedChapter = {
  id: string;
  courseId: string;
  title: string;
  sortOrder: number;
  unlockDay: number;
  lessons: PublishedLesson[];
};

export type PublishedCourseSnapshot = {
  id: string;
  title: string;
  category: string;
  excerpt: string;
  contentHtml: string;
  coverAssetId: string | null;
  accessPolicy: string;
  accessDays: number | null;
  sortOrder: number;
  draftVersion: number;
  teacherUserIds: string[];
  chapters: PublishedChapter[];
};

type CourseLifecycleError = Error & { code: string };

function lifecycleError(code: string, message: string): CourseLifecycleError {
  const error = new Error(message) as CourseLifecycleError;
  error.code = code;
  return error;
}

export function parseExpectedDraftVersion(value: unknown) {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 0) {
    throw lifecycleError(
      'VALIDATION_ERROR',
      'expectedDraftVersion 必须是非负整数'
    );
  }
  return value;
}

export function parsePublishedCourseSnapshot(
  value: unknown
): PublishedCourseSnapshot {
  let parsed = value;
  if (typeof parsed === 'string') {
    try {
      parsed = JSON.parse(parsed);
    } catch {
      throw lifecycleError('COURSE_SNAPSHOT_INVALID', '课程发布快照损坏');
    }
  }
  if (
    !parsed ||
    typeof parsed !== 'object' ||
    !Array.isArray((parsed as PublishedCourseSnapshot).chapters)
  ) {
    throw lifecycleError('COURSE_SNAPSHOT_INVALID', '课程发布快照损坏');
  }
  const normalized = parsed as PublishedCourseSnapshot;
  return {
    ...normalized,
    // 存量快照兼容：unlockDay 缺失/非法默认 1。
    chapters: normalized.chapters.map((chapter) => ({
      ...chapter,
      unlockDay: parseUnlockDay(chapter.unlockDay),
    })),
  };
}

async function writeCourseAudit(
  tx: any,
  input: {
    actorId: string;
    action: string;
    courseId: string;
    before: unknown;
    after: unknown;
    context?: CourseLifecycleAuditContext;
  }
) {
  await tx.insert(auditLog).values({
    id: getUuid(),
    actorId: input.actorId,
    action: input.action,
    resourceType: 'course',
    resourceId: input.courseId,
    beforeJson: JSON.stringify(input.before),
    afterJson: JSON.stringify(input.after),
    ip: input.context?.ip || null,
    userAgent: input.context?.userAgent || null,
  });
}

export async function advanceCourseDraft(
  tx: any,
  input: {
    courseId: string;
    expectedDraftVersion: unknown;
    actorId: string;
    action: string;
    before: unknown;
    after: unknown;
    auditContext?: CourseLifecycleAuditContext;
  }
) {
  const expectedDraftVersion = parseExpectedDraftVersion(
    input.expectedDraftVersion
  );
  const [updated] = await tx
    .update(course)
    .set({ draftVersion: expectedDraftVersion + 1 })
    .where(
      and(
        eq(course.id, input.courseId),
        eq(course.draftVersion, expectedDraftVersion),
        isNull(course.deletedAt)
      )
    )
    .returning();
  if (!updated) {
    throw lifecycleError(
      'VERSION_CONFLICT',
      '课程草稿版本已变化，请刷新后重试'
    );
  }

  await writeCourseAudit(tx, {
    actorId: input.actorId,
    action: input.action,
    courseId: input.courseId,
    before: { draftVersion: expectedDraftVersion, value: input.before },
    after: { draftVersion: expectedDraftVersion + 1, value: input.after },
    context: input.auditContext,
  });
  return updated;
}

async function loadDraftSnapshot(tx: any, targetCourse: any) {
  const chapters = await tx
    .select()
    .from(chapter)
    .where(
      and(eq(chapter.courseId, targetCourse.id), isNull(chapter.deletedAt))
    )
    .orderBy(asc(chapter.sortOrder), asc(chapter.id));
  const lessons = chapters.length
    ? await tx
        .select()
        .from(lesson)
        .where(
          and(
            inArray(
              lesson.chapterId,
              chapters.map((item: { id: string }) => item.id)
            ),
            isNull(lesson.deletedAt)
          )
        )
        .orderBy(asc(lesson.sortOrder), asc(lesson.id))
    : [];
  const lessonIds = lessons.map((item: { id: string }) => item.id);
  const bindings = lessonIds.length
    ? await tx
        .select({
          lessonId: lessonAssignment.lessonId,
          assignmentId: lessonAssignment.assignmentId,
          sortOrder: lessonAssignment.sortOrder,
          assignmentVersionId: assignment.publishedVersionId,
          availableFrom: assignment.availableFrom,
          dueAt: assignment.dueAt,
          maxAttempts: assignment.maxAttempts,
        })
        .from(lessonAssignment)
        .innerJoin(assignment, eq(assignment.id, lessonAssignment.assignmentId))
        .where(
          and(
            inArray(lessonAssignment.lessonId, lessonIds),
            isNull(assignment.deletedAt)
          )
        )
        .orderBy(
          asc(lessonAssignment.sortOrder),
          asc(lessonAssignment.assignmentId)
        )
    : [];
  const legacyAssignmentIds = lessons
    .map((item: any) => item.assignmentId)
    .filter((id: unknown): id is string => typeof id === 'string');
  const legacyAssignments = legacyAssignmentIds.length
    ? await tx
        .select({
          id: assignment.id,
          publishedVersionId: assignment.publishedVersionId,
          availableFrom: assignment.availableFrom,
          dueAt: assignment.dueAt,
          maxAttempts: assignment.maxAttempts,
        })
        .from(assignment)
        .where(
          and(
            inArray(assignment.id, legacyAssignmentIds),
            isNull(assignment.deletedAt)
          )
        )
    : [];
  const legacyById = new Map<string, (typeof legacyAssignments)[number]>(
    legacyAssignments.map((item: any) => [item.id, item])
  );
  const bindingsByLesson = new Map<string, PublishedAssignmentBinding[]>();
  for (const binding of bindings) {
    if (!binding.assignmentVersionId) {
      throw lifecycleError(
        'ASSIGNMENT_NOT_PUBLISHED',
        '课程包含尚未发布版本的作业'
      );
    }
    const current = bindingsByLesson.get(binding.lessonId) || [];
    current.push({
      assignmentId: binding.assignmentId,
      assignmentVersionId: binding.assignmentVersionId,
      sortOrder: binding.sortOrder,
      availableFrom: binding.availableFrom?.toISOString() ?? null,
      dueAt: binding.dueAt?.toISOString() ?? null,
      maxAttempts: binding.maxAttempts,
    });
    bindingsByLesson.set(binding.lessonId, current);
  }

  const lessonsByChapter = new Map<string, PublishedLesson[]>();
  for (const item of lessons) {
    const assignmentBindings = bindingsByLesson.get(item.id) || [];
    if (assignmentBindings.length === 0 && item.assignmentId) {
      const legacyAssignment = legacyById.get(item.assignmentId);
      if (!legacyAssignment?.publishedVersionId) {
        throw lifecycleError(
          'ASSIGNMENT_NOT_PUBLISHED',
          '课程包含尚未发布版本的作业'
        );
      }
      assignmentBindings.push({
        assignmentId: item.assignmentId,
        assignmentVersionId: legacyAssignment.publishedVersionId,
        sortOrder: 0,
        availableFrom: legacyAssignment.availableFrom?.toISOString() ?? null,
        dueAt: legacyAssignment.dueAt?.toISOString() ?? null,
        maxAttempts: legacyAssignment.maxAttempts,
      });
    }
    const current = lessonsByChapter.get(item.chapterId) || [];
    current.push({
      id: item.id,
      chapterId: item.chapterId,
      title: item.title,
      description: item.description,
      videoAssetId: item.videoAssetId,
      isRequired: item.isRequired,
      sortOrder: item.sortOrder,
      assignments: assignmentBindings,
    });
    lessonsByChapter.set(item.chapterId, current);
  }
  const teachers = await tx
    .select({ teacherUserId: courseTeacher.teacherUserId })
    .from(courseTeacher)
    .where(eq(courseTeacher.courseId, targetCourse.id))
    .orderBy(asc(courseTeacher.teacherUserId));

  return {
    id: targetCourse.id,
    title: targetCourse.title,
    category: targetCourse.category,
    excerpt: targetCourse.excerpt,
    contentHtml: targetCourse.contentHtml,
    coverAssetId: targetCourse.coverAssetId,
    accessPolicy: targetCourse.accessPolicy,
    accessDays: targetCourse.accessDays,
    sortOrder: targetCourse.sortOrder,
    draftVersion: targetCourse.draftVersion,
    teacherUserIds: teachers.map((item: any) => item.teacherUserId),
    chapters: chapters.map((item: any) => ({
      id: item.id,
      courseId: item.courseId,
      title: item.title,
      sortOrder: item.sortOrder,
      unlockDay: parseUnlockDay(item.unlockDay),
      lessons: lessonsByChapter.get(item.id) || [],
    })),
  } satisfies PublishedCourseSnapshot;
}

export async function publishCourseVersion(
  tx: any,
  input: {
    courseId: string;
    expectedDraftVersion: unknown;
    actorId: string;
    auditContext?: CourseLifecycleAuditContext;
  }
) {
  const expectedDraftVersion = parseExpectedDraftVersion(
    input.expectedDraftVersion
  );
  const [targetCourse] = await tx
    .select()
    .from(course)
    .where(and(eq(course.id, input.courseId), isNull(course.deletedAt)))
    .limit(1);
  if (!targetCourse) throw lifecycleError('NOT_FOUND', '课程不存在');
  if (targetCourse.draftVersion !== expectedDraftVersion) {
    throw lifecycleError(
      'VERSION_CONFLICT',
      '课程草稿版本已变化，请刷新后重试'
    );
  }

  const snapshot = await loadDraftSnapshot(tx, targetCourse);
  const [latest] = await tx
    .select({ versionNo: max(courseVersion.versionNo) })
    .from(courseVersion)
    .where(eq(courseVersion.courseId, input.courseId));
  const versionNo = Number(latest?.versionNo || 0) + 1;
  const versionId = getUuid();
  const publishedAt = new Date();
  await tx.insert(courseVersion).values({
    id: versionId,
    courseId: input.courseId,
    versionNo,
    draftVersion: expectedDraftVersion,
    title: snapshot.title,
    category: snapshot.category,
    excerpt: snapshot.excerpt,
    contentHtml: snapshot.contentHtml,
    coverAssetId: snapshot.coverAssetId,
    accessPolicy: snapshot.accessPolicy,
    accessDays: snapshot.accessDays,
    sortOrder: snapshot.sortOrder,
    snapshotJson: snapshot,
    createdBy: input.actorId,
    createdAt: publishedAt,
  });
  const [published] = await tx
    .update(course)
    .set({
      isPublished: true,
      publishedVersionId: versionId,
      publishedAt,
    })
    .where(
      and(
        eq(course.id, input.courseId),
        eq(course.draftVersion, expectedDraftVersion)
      )
    )
    .returning();
  if (!published) {
    throw lifecycleError(
      'VERSION_CONFLICT',
      '课程草稿版本已变化，请刷新后重试'
    );
  }
  await writeCourseAudit(tx, {
    actorId: input.actorId,
    action: 'course.publish',
    courseId: input.courseId,
    before: {
      isPublished: targetCourse.isPublished,
      publishedVersionId: targetCourse.publishedVersionId,
    },
    after: {
      isPublished: true,
      publishedVersionId: versionId,
      versionNo,
      draftVersion: expectedDraftVersion,
    },
    context: input.auditContext,
  });
  return { ...published, publishedVersion: versionNo };
}

export async function unpublishCourseVersion(
  tx: any,
  input: {
    courseId: string;
    expectedDraftVersion: unknown;
    actorId: string;
    auditContext?: CourseLifecycleAuditContext;
  }
) {
  const expectedDraftVersion = parseExpectedDraftVersion(
    input.expectedDraftVersion
  );
  const [targetCourse] = await tx
    .select()
    .from(course)
    .where(and(eq(course.id, input.courseId), isNull(course.deletedAt)))
    .limit(1);
  if (!targetCourse) throw lifecycleError('NOT_FOUND', '课程不存在');
  if (targetCourse.draftVersion !== expectedDraftVersion) {
    throw lifecycleError(
      'VERSION_CONFLICT',
      '课程草稿版本已变化，请刷新后重试'
    );
  }
  if (!targetCourse.isPublished) {
    throw lifecycleError('COURSE_NOT_PUBLISHED', '课程尚未发布');
  }
  const [updated] = await tx
    .update(course)
    .set({ isPublished: false })
    .where(
      and(
        eq(course.id, input.courseId),
        eq(course.draftVersion, expectedDraftVersion),
        eq(course.isPublished, true)
      )
    )
    .returning();
  if (!updated) {
    throw lifecycleError(
      'VERSION_CONFLICT',
      '课程发布状态已变化，请刷新后重试'
    );
  }
  await writeCourseAudit(tx, {
    actorId: input.actorId,
    action: 'course.unpublish',
    courseId: input.courseId,
    before: { isPublished: true },
    after: { isPublished: false },
    context: input.auditContext,
  });
  return updated;
}

export async function loadPublishedCourseSnapshot(tx: any, courseId: string) {
  const [row] = await tx
    .select({
      courseId: course.id,
      isPublished: course.isPublished,
      deletedAt: course.deletedAt,
      versionId: courseVersion.id,
      versionNo: courseVersion.versionNo,
      publishedAt: courseVersion.createdAt,
      snapshotJson: courseVersion.snapshotJson,
    })
    .from(course)
    .innerJoin(courseVersion, eq(courseVersion.id, course.publishedVersionId))
    .where(eq(course.id, courseId))
    .limit(1);
  if (!row || row.deletedAt) throw lifecycleError('NOT_FOUND', '课程不存在');
  if (!row.isPublished) {
    throw lifecycleError('COURSE_NOT_PUBLISHED', '课程尚未发布');
  }
  return {
    versionId: row.versionId,
    versionNo: row.versionNo,
    publishedAt: row.publishedAt,
    snapshot: parsePublishedCourseSnapshot(row.snapshotJson),
  };
}

export async function findPublishedLesson(tx: any, lessonId: string) {
  const [owner] = await tx
    .select({ courseId: chapter.courseId })
    .from(lesson)
    .innerJoin(chapter, eq(chapter.id, lesson.chapterId))
    .where(eq(lesson.id, lessonId))
    .limit(1);
  if (!owner) throw lifecycleError('NOT_FOUND', '小节不存在');
  const published = await loadPublishedCourseSnapshot(tx, owner.courseId);
  for (const publishedChapter of published.snapshot.chapters) {
    const publishedLesson = publishedChapter.lessons.find(
      (item) => item.id === lessonId
    );
    if (publishedLesson) {
      return {
        ...publishedLesson,
        courseId: owner.courseId,
        accessPolicy: published.snapshot.accessPolicy,
        courseVersionId: published.versionId,
        courseVersionNo: published.versionNo,
        chapterUnlockDay: parseUnlockDay(publishedChapter.unlockDay),
      };
    }
  }
  throw lifecycleError('NOT_FOUND', '小节不存在');
}
