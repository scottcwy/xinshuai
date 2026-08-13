import {
  and,
  asc,
  count,
  desc,
  eq,
  inArray,
  isNull,
  like,
  or,
} from 'drizzle-orm';

import { ROLES } from '@/core/auth/rbac';
import { db } from '@/core/db';
import {
  assignment,
  chapter,
  course,
  courseTeacher,
  courseVersion,
  lesson,
  lessonAssignment,
  mediaAsset,
} from '@/config/db/schema';
import { isManagedHlsAssetKeySet } from '@/modules/media/keys';
import { reconcileReadyVideoAssets } from '@/modules/media/management-service';
import { getUserRoles } from '@/modules/rbac/service';
import { isValidAccessDays } from '@/lib/access-days';
import { getUuid } from '@/lib/hash';

import {
  areLinkedMediaAssetsReady,
  assertCourseAccessPolicy,
  assertCoursePublishable,
} from './content-policy';
import {
  advanceCourseDraft,
  publishCourseVersion,
  unpublishCourseVersion,
  type CourseLifecycleAuditContext,
} from './lifecycle-service';
import type { AdminCourseListFilters } from './list-policy';

type CourseContentError = Error & { code: string };
type CourseListFilters = AdminCourseListFilters;

function contentError(code: string, message: string): CourseContentError {
  const error = new Error(message) as CourseContentError;
  error.code = code;
  return error;
}

function normalizeChapterUnlockDay(value: unknown): number {
  if (value === undefined) return 1;
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 1) {
    throw contentError('VALIDATION_ERROR', 'unlockDay 必须是正整数');
  }
  return value;
}

function isUniqueConflict(error: unknown) {
  const typed = error as { code?: unknown; constraint?: unknown } | null;
  return (
    typed?.code === '23505' &&
    (typed.constraint === undefined ||
      typed.constraint === 'uq_lesson_assignment_active')
  );
}

async function getCourseOrThrow(query: any, courseId: string) {
  const [result] = await query
    .select()
    .from(course)
    .where(and(eq(course.id, courseId), isNull(course.deletedAt)))
    .limit(1);
  if (!result) throw contentError('NOT_FOUND', '课程不存在');
  return result;
}

async function getChapterOrThrow(query: any, chapterId: string) {
  const [result] = await query
    .select()
    .from(chapter)
    .where(and(eq(chapter.id, chapterId), isNull(chapter.deletedAt)))
    .limit(1);
  if (!result) throw contentError('NOT_FOUND', '章节不存在');
  return result;
}

async function getLessonOrThrow(query: any, lessonId: string) {
  const [result] = await query
    .select()
    .from(lesson)
    .where(and(eq(lesson.id, lessonId), isNull(lesson.deletedAt)))
    .limit(1);
  if (!result) throw contentError('NOT_FOUND', '小节不存在');
  return result;
}

async function assertCourseVideoAsset(tx: any, assetId: string | null) {
  if (!assetId) return;
  const [asset] = await tx
    .select({
      id: mediaAsset.id,
      sourceKey: mediaAsset.sourceKey,
      manifestKey: mediaAsset.manifestKey,
    })
    .from(mediaAsset)
    .where(
      and(
        eq(mediaAsset.id, assetId),
        eq(mediaAsset.kind, 'video'),
        eq(mediaAsset.bucketClass, 'private-business'),
        eq(mediaAsset.status, 'ready'),
        isNull(mediaAsset.deletedAt)
      )
    )
    .limit(1);
  if (!asset || !isManagedHlsAssetKeySet({ assetId, ...asset })) {
    throw contentError('MEDIA_NOT_READY', '课程视频尚未准备完成');
  }
}

export async function listCoursesForUser(
  userId: string,
  options: { page: number; pageSize: number } & CourseListFilters
) {
  const courseFilters = [
    isNull(course.deletedAt),
    ...(options.search
      ? [
          or(
            like(course.title, `%${options.search}%`),
            like(course.category, `%${options.search}%`)
          )!,
        ]
      : []),
    ...(options.accessPolicy
      ? [eq(course.accessPolicy, options.accessPolicy)]
      : []),
    ...(options.isPublished === undefined
      ? []
      : [eq(course.isPublished, options.isPublished)]),
  ];
  const roles = await getUserRoles(userId);
  const isAdmin = roles.some(
    (item: { roleName: string }) => item.roleName === ROLES.ADMIN
  );
  if (isAdmin) {
    const [totalResult] = await db()
      .select({ count: count() })
      .from(course)
      .where(and(...courseFilters));
    const items = await db()
      .select()
      .from(course)
      .where(and(...courseFilters))
      .orderBy(desc(course.createdAt), asc(course.id))
      .limit(options.pageSize)
      .offset((options.page - 1) * options.pageSize);
    return {
      items,
      total: Number(totalResult?.count || 0),
    };
  }

  const where = and(eq(courseTeacher.teacherUserId, userId), ...courseFilters);
  const [totalResult] = await db()
    .select({ count: count() })
    .from(course)
    .innerJoin(courseTeacher, eq(courseTeacher.courseId, course.id))
    .where(where);
  const items = await db()
    .select({
      id: course.id,
      title: course.title,
      category: course.category,
      excerpt: course.excerpt,
      contentHtml: course.contentHtml,
      coverAssetId: course.coverAssetId,
      accessPolicy: course.accessPolicy,
      accessDays: course.accessDays,
      isPublished: course.isPublished,
      draftVersion: course.draftVersion,
      publishedVersionId: course.publishedVersionId,
      publishedAt: course.publishedAt,
      sortOrder: course.sortOrder,
      createdBy: course.createdBy,
      createdAt: course.createdAt,
      updatedAt: course.updatedAt,
      deletedAt: course.deletedAt,
    })
    .from(course)
    .innerJoin(courseTeacher, eq(courseTeacher.courseId, course.id))
    .where(where)
    .orderBy(desc(course.createdAt), asc(course.id))
    .limit(options.pageSize)
    .offset((options.page - 1) * options.pageSize);
  return {
    items,
    total: Number(totalResult?.count || 0),
  };
}

export async function getCourseWithStructure(courseId: string) {
  return db().transaction(async (tx: any) => {
    const targetCourse = await getCourseOrThrow(tx, courseId);
    const [publishedVersion] = targetCourse.publishedVersionId
      ? await tx
          .select({
            versionNo: courseVersion.versionNo,
            draftVersion: courseVersion.draftVersion,
          })
          .from(courseVersion)
          .where(eq(courseVersion.id, targetCourse.publishedVersionId))
          .limit(1)
      : [null];
    const chapters = await tx
      .select()
      .from(chapter)
      .where(and(eq(chapter.courseId, courseId), isNull(chapter.deletedAt)))
      .orderBy(asc(chapter.sortOrder), asc(chapter.id));
    const allLessons = chapters.length
      ? await tx
          .select()
          .from(lesson)
          .where(
            and(
              inArray(
                lesson.chapterId,
                chapters.map((item: any) => item.id)
              ),
              isNull(lesson.deletedAt)
            )
          )
          .orderBy(asc(lesson.sortOrder), asc(lesson.id))
      : [];
    const lessonsByChapter = new Map<string, any[]>();
    for (const item of allLessons) {
      const chapterLessons = lessonsByChapter.get(item.chapterId) || [];
      chapterLessons.push(item);
      lessonsByChapter.set(item.chapterId, chapterLessons);
    }
    return {
      ...targetCourse,
      publishedVersion: publishedVersion?.versionNo ?? null,
      publishedDraftVersion: publishedVersion?.draftVersion ?? null,
      hasUnpublishedChanges:
        !publishedVersion ||
        publishedVersion.draftVersion !== targetCourse.draftVersion,
      chapters: chapters.map((item: any) => ({
        ...item,
        lessons: lessonsByChapter.get(item.id) || [],
      })),
    };
  });
}

export async function createCourse(input: {
  title: string;
  category?: string;
  excerpt?: string;
  contentHtml?: string;
  coverAssetId?: string | null;
  accessPolicy?: string;
  accessDays?: number | null;
  sortOrder?: number;
  createdBy: string;
}) {
  const title = input.title.trim();
  if (!title) throw contentError('VALIDATION_ERROR', '课程标题不能为空');
  const accessPolicy = input.accessPolicy || 'free';
  assertCourseAccessPolicy(accessPolicy);
  if (input.accessDays != null && !isValidAccessDays(input.accessDays)) {
    throw contentError('VALIDATION_ERROR', '课程访问天数超出有效范围');
  }

  const [result] = await db()
    .insert(course)
    .values({
      id: getUuid(),
      title,
      category: input.category?.trim() || '',
      excerpt: input.excerpt?.trim() || '',
      contentHtml: input.contentHtml || '',
      coverAssetId: input.coverAssetId || null,
      accessPolicy,
      accessDays: input.accessDays ?? null,
      isPublished: false,
      sortOrder: input.sortOrder ?? 0,
      createdBy: input.createdBy,
    })
    .returning();
  return result;
}

export async function updateCourse(
  courseId: string,
  input: Partial<{
    title: string;
    category: string;
    excerpt: string;
    contentHtml: string;
    coverAssetId: string | null;
    accessPolicy: string;
    accessDays: number | null;
    sortOrder: number;
  }>,
  mutation: {
    expectedDraftVersion: unknown;
    actorId: string;
    auditContext?: CourseLifecycleAuditContext;
  }
) {
  if (input.title !== undefined && !input.title.trim()) {
    throw contentError('VALIDATION_ERROR', '课程标题不能为空');
  }
  if (input.accessPolicy !== undefined) {
    assertCourseAccessPolicy(input.accessPolicy);
  }
  if (input.accessDays !== undefined && input.accessDays !== null) {
    if (!isValidAccessDays(input.accessDays)) {
      throw contentError('VALIDATION_ERROR', '课程访问天数超出有效范围');
    }
  }
  const values = {
    ...(input.title === undefined ? {} : { title: input.title.trim() }),
    ...(input.category === undefined
      ? {}
      : { category: input.category.trim() }),
    ...(input.excerpt === undefined ? {} : { excerpt: input.excerpt.trim() }),
    ...(input.contentHtml === undefined
      ? {}
      : { contentHtml: input.contentHtml }),
    ...(input.coverAssetId === undefined
      ? {}
      : { coverAssetId: input.coverAssetId }),
    ...(input.accessPolicy === undefined
      ? {}
      : { accessPolicy: input.accessPolicy }),
    ...(input.accessDays === undefined ? {} : { accessDays: input.accessDays }),
    ...(input.sortOrder === undefined ? {} : { sortOrder: input.sortOrder }),
  };
  return db().transaction(async (tx: any) => {
    const targetCourse = await getCourseOrThrow(tx, courseId);
    if (Object.keys(values).length === 0) return targetCourse;
    await advanceCourseDraft(tx, {
      courseId,
      expectedDraftVersion: mutation.expectedDraftVersion,
      actorId: mutation.actorId,
      action: 'course.update',
      before: targetCourse,
      after: values,
      auditContext: mutation.auditContext,
    });
    const [result] = await tx
      .update(course)
      .set(values)
      .where(eq(course.id, courseId))
      .returning();
    if (!result) throw contentError('NOT_FOUND', '课程不存在');
    return result;
  });
}

export async function softDeleteCourse(input: {
  courseId: string;
  expectedDraftVersion: unknown;
  actorId: string;
  auditContext?: CourseLifecycleAuditContext;
}) {
  return db().transaction(async (tx: any) => {
    const targetCourse = await getCourseOrThrow(tx, input.courseId);
    await advanceCourseDraft(tx, {
      courseId: input.courseId,
      expectedDraftVersion: input.expectedDraftVersion,
      actorId: input.actorId,
      action: 'course.delete',
      before: targetCourse,
      after: { deletedAt: 'now', isPublished: false },
      auditContext: input.auditContext,
    });
    const [result] = await tx
      .update(course)
      .set({ deletedAt: new Date(), isPublished: false })
      .where(eq(course.id, input.courseId))
      .returning();
    if (!result) throw contentError('NOT_FOUND', '课程不存在');
    return result;
  });
}

export async function listChapters(courseId: string) {
  await getCourseOrThrow(db(), courseId);
  return db()
    .select()
    .from(chapter)
    .where(and(eq(chapter.courseId, courseId), isNull(chapter.deletedAt)))
    .orderBy(asc(chapter.sortOrder), asc(chapter.id));
}

export async function createChapter(input: {
  courseId: string;
  title: string;
  sortOrder?: number;
  unlockDay?: number;
  expectedDraftVersion: unknown;
  actorId: string;
  auditContext?: CourseLifecycleAuditContext;
}) {
  const title = input.title.trim();
  if (!title) throw contentError('VALIDATION_ERROR', '章节标题不能为空');
  const unlockDay = normalizeChapterUnlockDay(input.unlockDay);
  return db().transaction(async (tx: any) => {
    await getCourseOrThrow(tx, input.courseId);
    const chapterId = getUuid();
    await advanceCourseDraft(tx, {
      courseId: input.courseId,
      expectedDraftVersion: input.expectedDraftVersion,
      actorId: input.actorId,
      action: 'course.chapter.create',
      before: null,
      after: {
        id: chapterId,
        title,
        sortOrder: input.sortOrder ?? 0,
        unlockDay,
      },
      auditContext: input.auditContext,
    });
    const [result] = await tx
      .insert(chapter)
      .values({
        id: chapterId,
        courseId: input.courseId,
        title,
        sortOrder: input.sortOrder ?? 0,
        unlockDay,
      })
      .returning();
    return result;
  });
}

export async function getChapterCourseId(chapterId: string) {
  const targetChapter = await getChapterOrThrow(db(), chapterId);
  return targetChapter.courseId;
}

export async function getLessonCourseId(lessonId: string) {
  const targetLesson = await getLessonOrThrow(db(), lessonId);
  const targetChapter = await getChapterOrThrow(db(), targetLesson.chapterId);
  return targetChapter.courseId;
}

export async function updateChapter(input: {
  chapterId: string;
  title?: string;
  sortOrder?: number;
  unlockDay?: number;
  expectedDraftVersion: unknown;
  actorId: string;
  auditContext?: CourseLifecycleAuditContext;
}) {
  const title = input.title?.trim();
  if (input.title !== undefined && !title) {
    throw contentError('VALIDATION_ERROR', '章节标题不能为空');
  }
  const unlockDay =
    input.unlockDay === undefined
      ? undefined
      : normalizeChapterUnlockDay(input.unlockDay);
  return db().transaction(async (tx: any) => {
    const targetChapter = await getChapterOrThrow(tx, input.chapterId);
    const changes = {
      ...(title !== undefined ? { title } : {}),
      ...(input.sortOrder !== undefined ? { sortOrder: input.sortOrder } : {}),
      ...(unlockDay !== undefined ? { unlockDay } : {}),
    };
    await advanceCourseDraft(tx, {
      courseId: targetChapter.courseId,
      expectedDraftVersion: input.expectedDraftVersion,
      actorId: input.actorId,
      action: 'course.chapter.update',
      before: targetChapter,
      after: changes,
      auditContext: input.auditContext,
    });
    const [result] = await tx
      .update(chapter)
      .set(changes)
      .where(eq(chapter.id, input.chapterId))
      .returning();
    return result;
  });
}

export async function softDeleteChapter(input: {
  chapterId: string;
  expectedDraftVersion: unknown;
  actorId: string;
  auditContext?: CourseLifecycleAuditContext;
}) {
  return db().transaction(async (tx: any) => {
    const targetChapter = await getChapterOrThrow(tx, input.chapterId);
    await advanceCourseDraft(tx, {
      courseId: targetChapter.courseId,
      expectedDraftVersion: input.expectedDraftVersion,
      actorId: input.actorId,
      action: 'course.chapter.delete',
      before: targetChapter,
      after: { deletedAt: 'now' },
      auditContext: input.auditContext,
    });
    const deletedAt = new Date();
    await tx
      .update(lesson)
      .set({ deletedAt })
      .where(
        and(eq(lesson.chapterId, input.chapterId), isNull(lesson.deletedAt))
      );
    const [result] = await tx
      .update(chapter)
      .set({ deletedAt })
      .where(eq(chapter.id, input.chapterId))
      .returning();
    return result;
  });
}

export async function listLessons(chapterId: string) {
  await getChapterOrThrow(db(), chapterId);
  return db()
    .select()
    .from(lesson)
    .where(and(eq(lesson.chapterId, chapterId), isNull(lesson.deletedAt)))
    .orderBy(asc(lesson.sortOrder), asc(lesson.id));
}

export async function createLesson(input: {
  chapterId: string;
  title: string;
  description?: string;
  videoAssetId?: string | null;
  assignmentId?: string | null;
  isRequired?: boolean;
  sortOrder?: number;
  expectedDraftVersion: unknown;
  actorId: string;
  auditContext?: CourseLifecycleAuditContext;
}) {
  const title = input.title.trim();
  if (!title) throw contentError('VALIDATION_ERROR', '小节标题不能为空');
  try {
    return await db().transaction(async (tx: any) => {
      const targetChapter = await getChapterOrThrow(tx, input.chapterId);
      await getCourseOrThrow(tx, targetChapter.courseId);
      await assertCourseVideoAsset(tx, input.videoAssetId ?? null);
      if (input.assignmentId) {
        const [targetAssignment] = await tx
          .select({ id: assignment.id, courseId: assignment.courseId })
          .from(assignment)
          .where(
            and(
              eq(assignment.id, input.assignmentId),
              isNull(assignment.deletedAt)
            )
          )
          .limit(1);
        if (!targetAssignment) {
          throw contentError('ASSIGNMENT_NOT_FOUND', '作业不存在');
        }
        if (targetAssignment.courseId !== targetChapter.courseId) {
          throw contentError(
            'ASSIGNMENT_COURSE_CONFLICT',
            '作业与小节不属于同一课程'
          );
        }
        const [existingLink] = await tx
          .select({ id: lesson.id })
          .from(lesson)
          .where(
            and(
              eq(lesson.assignmentId, input.assignmentId),
              isNull(lesson.deletedAt)
            )
          )
          .limit(1);
        if (existingLink) {
          throw contentError('ASSIGNMENT_IN_USE', '作业已绑定到其他有效小节');
        }
      }

      const lessonId = getUuid();
      await advanceCourseDraft(tx, {
        courseId: targetChapter.courseId,
        expectedDraftVersion: input.expectedDraftVersion,
        actorId: input.actorId,
        action: 'course.lesson.create',
        before: null,
        after: {
          id: lessonId,
          chapterId: input.chapterId,
          title,
          videoAssetId: input.videoAssetId || null,
          assignmentId: input.assignmentId || null,
        },
        auditContext: input.auditContext,
      });
      const [result] = await tx
        .insert(lesson)
        .values({
          id: lessonId,
          chapterId: input.chapterId,
          title,
          description: input.description?.trim() || null,
          videoAssetId: input.videoAssetId || null,
          assignmentId: input.assignmentId || null,
          isRequired: input.isRequired ?? true,
          sortOrder: input.sortOrder ?? 0,
        })
        .returning();
      return result;
    });
  } catch (error) {
    if (isUniqueConflict(error)) {
      throw contentError('ASSIGNMENT_IN_USE', '作业已绑定到其他有效小节');
    }
    throw error;
  }
}

export async function updateLesson(input: {
  lessonId: string;
  title?: string;
  description?: string;
  videoAssetId?: string | null;
  assignmentId?: string | null;
  isRequired?: boolean;
  sortOrder?: number;
  expectedDraftVersion: unknown;
  actorId: string;
  auditContext?: CourseLifecycleAuditContext;
}) {
  const title = input.title?.trim();
  if (input.title !== undefined && !title) {
    throw contentError('VALIDATION_ERROR', '小节标题不能为空');
  }
  try {
    return await db().transaction(async (tx: any) => {
      const targetLesson = await getLessonOrThrow(tx, input.lessonId);
      const targetChapter = await getChapterOrThrow(tx, targetLesson.chapterId);
      if (input.videoAssetId !== undefined) {
        await assertCourseVideoAsset(tx, input.videoAssetId);
      }
      if (input.assignmentId) {
        const [targetAssignment] = await tx
          .select({ id: assignment.id, courseId: assignment.courseId })
          .from(assignment)
          .where(
            and(
              eq(assignment.id, input.assignmentId),
              isNull(assignment.deletedAt)
            )
          )
          .limit(1);
        if (!targetAssignment) {
          throw contentError('ASSIGNMENT_NOT_FOUND', '作业不存在');
        }
        if (targetAssignment.courseId !== targetChapter.courseId) {
          throw contentError(
            'ASSIGNMENT_COURSE_CONFLICT',
            '作业与小节不属于同一课程'
          );
        }
        const [existingLink] = await tx
          .select({ id: lesson.id })
          .from(lesson)
          .where(
            and(
              eq(lesson.assignmentId, input.assignmentId),
              isNull(lesson.deletedAt)
            )
          )
          .limit(1);
        if (existingLink && existingLink.id !== input.lessonId) {
          throw contentError('ASSIGNMENT_IN_USE', '作业已绑定到其他有效小节');
        }
      }
      const changes = {
        ...(title !== undefined ? { title } : {}),
        ...(input.description !== undefined
          ? { description: input.description.trim() || null }
          : {}),
        ...(input.videoAssetId !== undefined
          ? { videoAssetId: input.videoAssetId || null }
          : {}),
        ...(input.assignmentId !== undefined
          ? { assignmentId: input.assignmentId || null }
          : {}),
        ...(input.isRequired !== undefined
          ? { isRequired: input.isRequired }
          : {}),
        ...(input.sortOrder !== undefined
          ? { sortOrder: input.sortOrder }
          : {}),
      };
      await advanceCourseDraft(tx, {
        courseId: targetChapter.courseId,
        expectedDraftVersion: input.expectedDraftVersion,
        actorId: input.actorId,
        action: 'course.lesson.update',
        before: targetLesson,
        after: changes,
        auditContext: input.auditContext,
      });
      const [result] = await tx
        .update(lesson)
        .set(changes)
        .where(eq(lesson.id, input.lessonId))
        .returning();
      return result;
    });
  } catch (error) {
    if (isUniqueConflict(error)) {
      throw contentError('ASSIGNMENT_IN_USE', '作业已绑定到其他有效小节');
    }
    throw error;
  }
}

export async function softDeleteLesson(input: {
  lessonId: string;
  expectedDraftVersion: unknown;
  actorId: string;
  auditContext?: CourseLifecycleAuditContext;
}) {
  return db().transaction(async (tx: any) => {
    const targetLesson = await getLessonOrThrow(tx, input.lessonId);
    const targetChapter = await getChapterOrThrow(tx, targetLesson.chapterId);
    await advanceCourseDraft(tx, {
      courseId: targetChapter.courseId,
      expectedDraftVersion: input.expectedDraftVersion,
      actorId: input.actorId,
      action: 'course.lesson.delete',
      before: targetLesson,
      after: { deletedAt: 'now' },
      auditContext: input.auditContext,
    });
    const [result] = await tx
      .update(lesson)
      .set({ deletedAt: new Date() })
      .where(eq(lesson.id, input.lessonId))
      .returning();
    return result;
  });
}

async function reconcileCourseReadyVideoAssets(
  courseId: string,
  signal?: AbortSignal
) {
  const readyMediaAssets = await db().transaction(async (tx: any) => {
    const chapters = await tx
      .select({ id: chapter.id })
      .from(chapter)
      .where(and(eq(chapter.courseId, courseId), isNull(chapter.deletedAt)));
    if (!chapters.length) return [];

    const lessons = await tx
      .select({ videoAssetId: lesson.videoAssetId })
      .from(lesson)
      .where(
        and(
          inArray(
            lesson.chapterId,
            chapters.map((item: { id: string }) => item.id)
          ),
          isNull(lesson.deletedAt)
        )
      );
    const assetIds: string[] = [
      ...new Set<string>(
        lessons
          .map((item: { videoAssetId: string | null }) => item.videoAssetId)
          .filter((assetId: string | null): assetId is string =>
            Boolean(assetId)
          )
      ),
    ];
    if (!assetIds.length) return [];

    return tx
      .select()
      .from(mediaAsset)
      .where(
        and(
          inArray(mediaAsset.id, assetIds),
          eq(mediaAsset.status, 'ready'),
          isNull(mediaAsset.deletedAt)
        )
      );
  });
  await reconcileReadyVideoAssets(readyMediaAssets, undefined, signal);
}

export async function publishCourse(input: {
  courseId: string;
  expectedDraftVersion: unknown;
  actorId: string;
  auditContext?: CourseLifecycleAuditContext;
  signal?: AbortSignal;
}) {
  await reconcileCourseReadyVideoAssets(input.courseId, input.signal);
  return db().transaction(async (tx: any) => {
    const targetCourse = await getCourseOrThrow(tx, input.courseId);
    const [chapterCount] = await tx
      .select({ count: count() })
      .from(chapter)
      .where(
        and(eq(chapter.courseId, input.courseId), isNull(chapter.deletedAt))
      );
    const chapters = await tx
      .select({ id: chapter.id })
      .from(chapter)
      .where(
        and(eq(chapter.courseId, input.courseId), isNull(chapter.deletedAt))
      );
    const flatLessons = chapters.length
      ? await tx
          .select()
          .from(lesson)
          .where(
            and(
              inArray(
                lesson.chapterId,
                chapters.map((item: any) => item.id)
              ),
              isNull(lesson.deletedAt)
            )
          )
      : [];
    const [teacherCount] = await tx
      .select({ count: count() })
      .from(courseTeacher)
      .where(eq(courseTeacher.courseId, input.courseId));
    const lessonIds = flatLessons.map((item: any) => item.id);
    const [bindingCount] = lessonIds.length
      ? await tx
          .select({ count: count() })
          .from(lessonAssignment)
          .where(inArray(lessonAssignment.lessonId, lessonIds))
      : [{ count: 0 }];
    const requiresManualReview =
      Number(bindingCount?.count || 0) > 0 ||
      flatLessons.some((item: any) => item.assignmentId !== null);
    const linkedVideoAssetIds: Array<string | null> = flatLessons.map(
      (item: any) => item.videoAssetId ?? null
    );
    const uniqueVideoAssetIds = [
      ...new Set(
        linkedVideoAssetIds.filter(
          (assetId: string | null): assetId is string => Boolean(assetId)
        )
      ),
    ];
    const readyMediaAssets = uniqueVideoAssetIds.length
      ? await tx
          .select()
          .from(mediaAsset)
          .where(
            and(
              inArray(mediaAsset.id, uniqueVideoAssetIds),
              eq(mediaAsset.status, 'ready'),
              isNull(mediaAsset.deletedAt)
            )
          )
      : [];
    const allVideosReady = areLinkedMediaAssetsReady(
      linkedVideoAssetIds,
      readyMediaAssets
        .filter(
          (asset: {
            id: string;
            sourceKey: string;
            manifestKey: string | null;
          }) => isManagedHlsAssetKeySet({ assetId: asset.id, ...asset })
        )
        .map((asset: { id: string }) => asset.id)
    );
    assertCoursePublishable({
      title: targetCourse.title,
      excerpt: targetCourse.excerpt,
      accessPolicy: targetCourse.accessPolicy,
      chapterCount: Number(chapterCount?.count || 0),
      lessonCount: flatLessons.length,
      teacherCount: Number(teacherCount?.count || 0),
      requiresManualReview,
      allVideosReady,
    });
    return publishCourseVersion(tx, {
      courseId: input.courseId,
      expectedDraftVersion: input.expectedDraftVersion,
      actorId: input.actorId,
      auditContext: input.auditContext,
    });
  });
}

export async function unpublishCourse(input: {
  courseId: string;
  expectedDraftVersion: unknown;
  actorId: string;
  auditContext?: CourseLifecycleAuditContext;
}) {
  return db().transaction((tx: any) => unpublishCourseVersion(tx, input));
}

export async function listCourseVersions(courseId: string) {
  await getCourseOrThrow(db(), courseId);
  return db()
    .select({
      id: courseVersion.id,
      versionNo: courseVersion.versionNo,
      snapshotJson: courseVersion.snapshotJson,
      createdBy: courseVersion.createdBy,
      createdAt: courseVersion.createdAt,
    })
    .from(courseVersion)
    .where(eq(courseVersion.courseId, courseId))
    .orderBy(desc(courseVersion.versionNo));
}
