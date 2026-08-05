import { aliasedTable, and, asc, eq, inArray, isNull, max } from 'drizzle-orm';

import {
  assignment,
  assignmentVersion,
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

export type PublishedAssignment = PublishedAssignmentBinding & {
  courseId: string;
  lessonId: string;
  lessonTitle: string;
  chapterId: string;
  chapterTitle: string;
  chapterUnlockDay: number;
  accessPolicy: string;
  courseVersionId: string;
  courseVersionNo: number;
};

export type PublishedCourseSnapshotResult = {
  courseId: string;
  versionId: string;
  versionNo: number;
  publishedAt: Date;
  currentVersionId: string;
  currentAccessPolicy: string;
  isCurrentVersion: boolean;
  snapshot: PublishedCourseSnapshot;
};

export type PublishedLessonMatch = PublishedLesson & {
  courseId: string;
  accessPolicy: string;
  courseVersionId: string;
  courseVersionNo: number;
  chapterUnlockDay: number;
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

function invalidSnapshot(): never {
  throw lifecycleError('COURSE_SNAPSHOT_INVALID', '课程发布快照损坏');
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function isSnapshotId(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0;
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
  let parsed: unknown = value;
  if (typeof parsed === 'string') {
    try {
      parsed = JSON.parse(parsed);
    } catch {
      invalidSnapshot();
    }
  }

  if (!isRecord(parsed) || !isSnapshotId(parsed.id)) invalidSnapshot();
  if (!Array.isArray(parsed.chapters)) invalidSnapshot();

  const chapterIds = new Set<string>();
  const lessonIds = new Set<string>();
  const bindingKeys = new Set<string>();
  const chapters = parsed.chapters.map((rawChapter) => {
    if (
      !isRecord(rawChapter) ||
      !isSnapshotId(rawChapter.id) ||
      rawChapter.courseId !== parsed.id ||
      !Array.isArray(rawChapter.lessons) ||
      chapterIds.has(rawChapter.id)
    ) {
      invalidSnapshot();
    }
    chapterIds.add(rawChapter.id);

    const lessons = rawChapter.lessons.map((rawLesson) => {
      if (
        !isRecord(rawLesson) ||
        !isSnapshotId(rawLesson.id) ||
        rawLesson.chapterId !== rawChapter.id ||
        !Array.isArray(rawLesson.assignments) ||
        lessonIds.has(rawLesson.id)
      ) {
        invalidSnapshot();
      }
      lessonIds.add(rawLesson.id);

      const assignments = rawLesson.assignments.map((rawBinding) => {
        if (
          !isRecord(rawBinding) ||
          !isSnapshotId(rawBinding.assignmentId) ||
          !isSnapshotId(rawBinding.assignmentVersionId) ||
          bindingKeys.has(`${rawLesson.id}:${rawBinding.assignmentId}`)
        ) {
          invalidSnapshot();
        }
        bindingKeys.add(`${rawLesson.id}:${rawBinding.assignmentId}`);
        return rawBinding as PublishedAssignmentBinding;
      });

      return {
        ...rawLesson,
        assignments,
      } as PublishedLesson;
    });

    return {
      ...rawChapter,
      unlockDay: parseUnlockDay(rawChapter.unlockDay),
      lessons,
    } as PublishedChapter;
  });
  const normalized = parsed as PublishedCourseSnapshot;

  return {
    ...normalized,
    chapters,
  } as PublishedCourseSnapshot;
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

async function validatePublishedSnapshotReferences(
  tx: any,
  input: {
    courseId: string;
    versionCourseId: string;
    snapshot: PublishedCourseSnapshot;
  }
) {
  if (
    input.versionCourseId !== input.courseId ||
    input.snapshot.id !== input.courseId
  ) {
    invalidSnapshot();
  }

  const chapterIds = input.snapshot.chapters.map((item) => item.id);
  const chapterRows = chapterIds.length
    ? await tx
        .select({ id: chapter.id, courseId: chapter.courseId })
        .from(chapter)
        .where(inArray(chapter.id, chapterIds))
    : [];
  const chapterById = new Map<string, { id: string; courseId: string }>(
    chapterRows.map((item: { id: string; courseId: string }) => [item.id, item])
  );
  if (
    chapterRows.length !== chapterIds.length ||
    input.snapshot.chapters.some(
      (item) => chapterById.get(item.id)?.courseId !== input.courseId
    )
  ) {
    invalidSnapshot();
  }

  const lessonEntries = input.snapshot.chapters.flatMap((item) =>
    item.lessons.map((lessonItem) => ({
      lessonId: lessonItem.id,
      chapterId: item.id,
    }))
  );
  const lessonIds = lessonEntries.map((item) => item.lessonId);
  const lessonRows = lessonIds.length
    ? await tx
        .select({
          id: lesson.id,
          chapterId: lesson.chapterId,
          chapterCourseId: chapter.courseId,
        })
        .from(lesson)
        .innerJoin(chapter, eq(chapter.id, lesson.chapterId))
        .where(inArray(lesson.id, lessonIds))
    : [];
  const lessonById = new Map<
    string,
    { id: string; chapterId: string; chapterCourseId: string }
  >(
    lessonRows.map(
      (item: { id: string; chapterId: string; chapterCourseId: string }) => [
        item.id,
        item,
      ]
    )
  );
  if (
    lessonRows.length !== lessonIds.length ||
    lessonEntries.some((item) => {
      const row = lessonById.get(item.lessonId);
      return (
        row?.chapterId !== item.chapterId ||
        row.chapterCourseId !== input.courseId
      );
    })
  ) {
    invalidSnapshot();
  }

  const bindings = input.snapshot.chapters.flatMap((item) =>
    item.lessons.flatMap((lessonItem) => lessonItem.assignments)
  );
  const bindingFacts = new Map<
    string,
    Pick<
      PublishedAssignmentBinding,
      'assignmentVersionId' | 'availableFrom' | 'dueAt' | 'maxAttempts'
    >
  >();
  for (const binding of bindings) {
    const existing = bindingFacts.get(binding.assignmentId);
    if (
      existing &&
      (existing.assignmentVersionId !== binding.assignmentVersionId ||
        existing.availableFrom !== binding.availableFrom ||
        existing.dueAt !== binding.dueAt ||
        existing.maxAttempts !== binding.maxAttempts)
    ) {
      invalidSnapshot();
    }
    bindingFacts.set(binding.assignmentId, binding);
  }
  const assignmentIds = [...new Set(bindings.map((item) => item.assignmentId))];
  const assignmentRows = assignmentIds.length
    ? await tx
        .select({
          id: assignment.id,
          courseId: assignment.courseId,
        })
        .from(assignment)
        .where(inArray(assignment.id, assignmentIds))
    : [];
  const assignmentById = new Map<
    string,
    { id: string; courseId: string | null }
  >(
    assignmentRows.map((item: { id: string; courseId: string | null }) => [
      item.id,
      item,
    ])
  );
  if (
    assignmentRows.length !== assignmentIds.length ||
    assignmentIds.some((id) => {
      const row = assignmentById.get(id);
      return row?.courseId !== input.courseId;
    })
  ) {
    invalidSnapshot();
  }

  const versionIds = [
    ...new Set(bindings.map((item) => item.assignmentVersionId)),
  ];
  const versionRows = versionIds.length
    ? await tx
        .select({
          id: assignmentVersion.id,
          assignmentId: assignmentVersion.assignmentId,
        })
        .from(assignmentVersion)
        .where(inArray(assignmentVersion.id, versionIds))
    : [];
  const versionById = new Map<string, { id: string; assignmentId: string }>(
    versionRows.map((item: { id: string; assignmentId: string }) => [
      item.id,
      item,
    ])
  );
  if (
    versionRows.length !== versionIds.length ||
    bindings.some(
      (item) =>
        versionById.get(item.assignmentVersionId)?.assignmentId !==
        item.assignmentId
    )
  ) {
    invalidSnapshot();
  }
}

export async function loadPublishedCourseSnapshot(
  tx: any,
  courseId: string,
  courseVersionId?: string
): Promise<PublishedCourseSnapshotResult> {
  const requestedVersionId = courseVersionId?.trim() || undefined;
  const requestedCourseVersion = aliasedTable(
    courseVersion,
    'requested_course_version'
  );
  const currentCourseVersion = aliasedTable(
    courseVersion,
    'current_course_version'
  );
  const [row] = await tx
    .select({
      courseId: course.id,
      isPublished: course.isPublished,
      deletedAt: course.deletedAt,
      versionId: requestedCourseVersion.id,
      versionNo: requestedCourseVersion.versionNo,
      publishedAt: requestedCourseVersion.createdAt,
      snapshotJson: requestedCourseVersion.snapshotJson,
      versionCourseId: requestedCourseVersion.courseId,
      currentVersionId: currentCourseVersion.id,
      currentVersionCourseId: currentCourseVersion.courseId,
      currentAccessPolicy: currentCourseVersion.accessPolicy,
    })
    .from(course)
    .innerJoin(
      currentCourseVersion,
      eq(currentCourseVersion.id, course.publishedVersionId)
    )
    .innerJoin(
      requestedCourseVersion,
      requestedVersionId
        ? and(
            eq(requestedCourseVersion.id, requestedVersionId),
            eq(requestedCourseVersion.courseId, course.id)
          )
        : eq(requestedCourseVersion.id, course.publishedVersionId)
    )
    .where(eq(course.id, courseId))
    .limit(1);
  if (!row) {
    throw lifecycleError(
      requestedVersionId ? 'COURSE_VERSION_CHANGED' : 'NOT_FOUND',
      requestedVersionId ? '课程发布版本已变化，请刷新后重试' : '课程不存在'
    );
  }
  if (row.deletedAt) throw lifecycleError('NOT_FOUND', '课程不存在');
  if (!row.isPublished) {
    throw lifecycleError('COURSE_NOT_PUBLISHED', '课程尚未发布');
  }
  if (row.currentVersionCourseId !== row.courseId) invalidSnapshot();
  const snapshot = parsePublishedCourseSnapshot(row.snapshotJson);
  await validatePublishedSnapshotReferences(tx, {
    courseId: row.courseId,
    versionCourseId: row.versionCourseId,
    snapshot,
  });
  return {
    courseId: row.courseId,
    versionId: row.versionId,
    versionNo: row.versionNo,
    publishedAt: row.publishedAt,
    currentVersionId: row.currentVersionId,
    currentAccessPolicy: row.currentAccessPolicy,
    isCurrentVersion: row.versionId === row.currentVersionId,
    snapshot,
  };
}

export function findPublishedLessonInSnapshot(
  published: PublishedCourseSnapshotResult,
  lessonId: string
): PublishedLessonMatch {
  for (const publishedChapter of published.snapshot.chapters) {
    const publishedLesson = publishedChapter.lessons.find(
      (item) => item.id === lessonId
    );
    if (publishedLesson) {
      return {
        ...publishedLesson,
        courseId: published.courseId,
        accessPolicy: published.currentAccessPolicy,
        courseVersionId: published.versionId,
        courseVersionNo: published.versionNo,
        chapterUnlockDay: parseUnlockDay(publishedChapter.unlockDay),
      };
    }
  }
  throw lifecycleError('NOT_FOUND', '小节不存在');
}

export async function loadPublishedLessonContext(
  tx: any,
  lessonId: string,
  courseVersionId?: string
) {
  const [owner] = await tx
    .select({ courseId: chapter.courseId })
    .from(lesson)
    .innerJoin(chapter, eq(chapter.id, lesson.chapterId))
    .where(eq(lesson.id, lessonId))
    .limit(1);
  if (!owner) throw lifecycleError('NOT_FOUND', '小节不存在');
  const published = await loadPublishedCourseSnapshot(
    tx,
    owner.courseId,
    courseVersionId
  );
  return {
    published,
    lesson: findPublishedLessonInSnapshot(published, lessonId),
  };
}

export async function findPublishedLesson(
  tx: any,
  lessonId: string,
  courseVersionId?: string
) {
  return (await loadPublishedLessonContext(tx, lessonId, courseVersionId))
    .lesson;
}

export function findPublishedAssignmentInSnapshot(
  published: PublishedCourseSnapshotResult,
  assignmentId: string,
  lessonId?: string
): PublishedAssignment {
  const matches = findPublishedAssignmentsInSnapshot(published, assignmentId);
  const match = lessonId
    ? matches.find((item) => item.lessonId === lessonId)
    : matches[0];
  if (match) return match;
  throw lifecycleError('NOT_FOUND', '作业不存在');
}

export function findPublishedAssignmentsInSnapshot(
  published: PublishedCourseSnapshotResult,
  assignmentId: string
): PublishedAssignment[] {
  const matches: PublishedAssignment[] = [];
  for (const publishedChapter of published.snapshot.chapters) {
    for (const publishedLesson of publishedChapter.lessons) {
      const binding = publishedLesson.assignments.find(
        (item) => item.assignmentId === assignmentId
      );
      if (!binding) continue;
      matches.push({
        ...binding,
        courseId: published.courseId,
        lessonId: publishedLesson.id,
        lessonTitle: publishedLesson.title,
        chapterId: publishedChapter.id,
        chapterTitle: publishedChapter.title,
        chapterUnlockDay: parseUnlockDay(publishedChapter.unlockDay),
        accessPolicy: published.currentAccessPolicy,
        courseVersionId: published.versionId,
        courseVersionNo: published.versionNo,
      });
    }
  }
  if (matches.length === 0) {
    throw lifecycleError('NOT_FOUND', '作业不存在');
  }
  return matches;
}

export async function findPublishedAssignment(
  tx: any,
  assignmentId: string,
  lessonId?: string,
  courseVersionId?: string
) {
  const { assignments } = await loadPublishedAssignmentContext(
    tx,
    assignmentId,
    courseVersionId
  );
  const match = lessonId
    ? assignments.find((item) => item.lessonId === lessonId)
    : assignments[0];
  if (!match) throw lifecycleError('NOT_FOUND', '作业不存在');
  return match;
}

export async function loadPublishedAssignmentContext(
  tx: any,
  assignmentId: string,
  courseVersionId?: string
) {
  const [owner] = await tx
    .select({ courseId: assignment.courseId })
    .from(assignment)
    .where(eq(assignment.id, assignmentId))
    .limit(1);
  if (!owner?.courseId) {
    throw lifecycleError('NOT_FOUND', '作业不存在');
  }

  const published = await loadPublishedCourseSnapshot(
    tx,
    owner.courseId,
    courseVersionId
  );
  return {
    published,
    assignments: findPublishedAssignmentsInSnapshot(published, assignmentId),
  };
}
