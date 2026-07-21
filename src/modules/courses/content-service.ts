import { and, asc, count, desc, eq, inArray, isNull } from 'drizzle-orm';

import { ROLES } from '@/core/auth/rbac';
import { db } from '@/core/db';
import {
  assignment,
  auditLog,
  chapter,
  course,
  courseTeacher,
  lesson,
  mediaAsset,
} from '@/config/db/schema';
import { getUserRoles } from '@/modules/rbac/service';
import { getUuid } from '@/lib/hash';

import {
  areLinkedMediaAssetsReady,
  assertCourseAccessPolicy,
  assertCoursePublishable,
} from './content-policy';

type CourseContentError = Error & { code: string };

function contentError(code: string, message: string): CourseContentError {
  const error = new Error(message) as CourseContentError;
  error.code = code;
  return error;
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

export async function listCoursesForUser(
  userId: string,
  options: { page: number; pageSize: number }
) {
  const roles = await getUserRoles(userId);
  const isAdmin = roles.some(
    (item: { roleName: string }) => item.roleName === ROLES.ADMIN
  );
  if (isAdmin) {
    const [totalResult] = await db()
      .select({ count: count() })
      .from(course)
      .where(isNull(course.deletedAt));
    const items = await db()
      .select()
      .from(course)
      .where(isNull(course.deletedAt))
      .orderBy(desc(course.createdAt), asc(course.id))
      .limit(options.pageSize)
      .offset((options.page - 1) * options.pageSize);
    return {
      items,
      total: Number(totalResult?.count || 0),
    };
  }

  const where = and(
    eq(courseTeacher.teacherUserId, userId),
    isNull(course.deletedAt)
  );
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
  }>
) {
  await getCourseOrThrow(db(), courseId);
  if (input.title !== undefined && !input.title.trim()) {
    throw contentError('VALIDATION_ERROR', '课程标题不能为空');
  }
  if (input.accessPolicy !== undefined) {
    assertCourseAccessPolicy(input.accessPolicy);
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
  if (Object.keys(values).length === 0) return getCourseOrThrow(db(), courseId);
  const [result] = await db()
    .update(course)
    .set(values)
    .where(eq(course.id, courseId))
    .returning();
  if (!result) throw contentError('NOT_FOUND', '课程不存在');
  return result;
}

export async function softDeleteCourse(courseId: string) {
  await getCourseOrThrow(db(), courseId);
  const [result] = await db()
    .update(course)
    .set({ deletedAt: new Date(), isPublished: false })
    .where(eq(course.id, courseId))
    .returning();
  if (!result) throw contentError('NOT_FOUND', '课程不存在');
  return result;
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
}) {
  await getCourseOrThrow(db(), input.courseId);
  const title = input.title.trim();
  if (!title) throw contentError('VALIDATION_ERROR', '章节标题不能为空');
  const [result] = await db()
    .insert(chapter)
    .values({
      id: getUuid(),
      courseId: input.courseId,
      title,
      sortOrder: input.sortOrder ?? 0,
    })
    .returning();
  return result;
}

export async function getChapterCourseId(chapterId: string) {
  const targetChapter = await getChapterOrThrow(db(), chapterId);
  return targetChapter.courseId;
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
}) {
  const title = input.title.trim();
  if (!title) throw contentError('VALIDATION_ERROR', '小节标题不能为空');
  try {
    return await db().transaction(async (tx: any) => {
      await getChapterOrThrow(tx, input.chapterId);
      if (input.assignmentId) {
        const [targetAssignment] = await tx
          .select({ id: assignment.id })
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

      const [result] = await tx
        .insert(lesson)
        .values({
          id: getUuid(),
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

export async function listAssignments(options: {
  page: number;
  pageSize: number;
}) {
  const [totalResult] = await db()
    .select({ count: count() })
    .from(assignment)
    .where(isNull(assignment.deletedAt));
  const items = await db()
    .select()
    .from(assignment)
    .where(isNull(assignment.deletedAt))
    .orderBy(desc(assignment.createdAt), asc(assignment.id))
    .limit(options.pageSize)
    .offset((options.page - 1) * options.pageSize);
  return {
    items,
    total: Number(totalResult?.count || 0),
  };
}

export async function createAssignment(input: {
  name: string;
  contentHtml?: string;
  contentText?: string;
}) {
  const name = input.name.trim();
  if (!name) throw contentError('VALIDATION_ERROR', '作业名称不能为空');
  const [result] = await db()
    .insert(assignment)
    .values({
      id: getUuid(),
      name,
      contentHtml: input.contentHtml || '',
      contentText: input.contentText || '',
    })
    .returning();
  return result;
}

export async function publishCourse(courseId: string, actorId: string) {
  return db().transaction(async (tx: any) => {
    const targetCourse = await getCourseOrThrow(tx, courseId);
    const [chapterCount] = await tx
      .select({ count: count() })
      .from(chapter)
      .where(and(eq(chapter.courseId, courseId), isNull(chapter.deletedAt)));
    const chapters = await tx
      .select({ id: chapter.id })
      .from(chapter)
      .where(and(eq(chapter.courseId, courseId), isNull(chapter.deletedAt)));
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
      .where(eq(courseTeacher.courseId, courseId));
    const requiresManualReview = flatLessons.some(
      (item: any) => item.assignmentId !== null
    );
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
          .select({ id: mediaAsset.id })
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
      readyMediaAssets.map((item: { id: string }) => item.id)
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
    const [published] = await tx
      .update(course)
      .set({ isPublished: true })
      .where(eq(course.id, courseId))
      .returning();
    await tx.insert(auditLog).values({
      id: getUuid(),
      actorId,
      action: 'course.publish',
      resourceType: 'course',
      resourceId: courseId,
      beforeJson: JSON.stringify({ isPublished: targetCourse.isPublished }),
      afterJson: JSON.stringify({ isPublished: true }),
      ip: null,
      userAgent: null,
    });
    return published;
  });
}
