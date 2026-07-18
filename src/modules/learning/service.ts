import { and, asc, count, eq, inArray, isNull, or } from 'drizzle-orm';

import { db } from '@/core/db';
import {
  assignment,
  chapter,
  course,
  lesson,
  lessonProgress,
  mediaAsset,
  videoProgress,
} from '@/config/db/schema';
import { hasActiveCourseAccess } from '@/modules/course-access/service';

import {
  assertPositionWithinDuration,
  assertProgressPayload,
  mergeCompleted,
} from './policy';

type LearningServiceError = Error & { code: string };

function learningError(code: string, message: string): LearningServiceError {
  const error = new Error(message) as LearningServiceError;
  error.code = code;
  return error;
}

type CourseRecord = {
  id: string;
  title: string;
  category: string;
  excerpt: string;
  coverAssetId: string | null;
  accessPolicy: string;
  isPublished: boolean;
  deletedAt: Date | null;
};

type CourseAccessTarget = Pick<CourseRecord, 'id' | 'accessPolicy'>;

function assertKnownAccessPolicy(accessPolicy: string) {
  if (accessPolicy !== 'free' && accessPolicy !== 'restricted') {
    throw learningError('COURSE_ACCESS_POLICY_INVALID', '课程访问策略无效');
  }
}

async function getCourseOrThrow(query: any, courseId: string) {
  const [targetCourse] = await query
    .select({
      id: course.id,
      title: course.title,
      category: course.category,
      excerpt: course.excerpt,
      coverAssetId: course.coverAssetId,
      accessPolicy: course.accessPolicy,
      isPublished: course.isPublished,
      deletedAt: course.deletedAt,
    })
    .from(course)
    .where(eq(course.id, courseId))
    .limit(1);

  if (!targetCourse || targetCourse.deletedAt) {
    throw learningError('NOT_FOUND', '课程不存在');
  }
  if (!targetCourse.isPublished) {
    throw learningError('COURSE_NOT_PUBLISHED', '课程尚未发布');
  }
  assertKnownAccessPolicy(targetCourse.accessPolicy);
  return targetCourse as CourseRecord;
}

async function hasCourseProgressHistory(
  query: any,
  userId: string,
  courseId: string
) {
  const [lessonHistory] = await query
    .select({ lessonId: lessonProgress.lessonId })
    .from(lessonProgress)
    .innerJoin(lesson, eq(lesson.id, lessonProgress.lessonId))
    .innerJoin(chapter, eq(chapter.id, lesson.chapterId))
    .where(
      and(
        eq(lessonProgress.userId, userId),
        eq(chapter.courseId, courseId),
        isNull(lesson.deletedAt),
        isNull(chapter.deletedAt)
      )
    )
    .limit(1);
  if (lessonHistory) return true;

  const [videoHistory] = await query
    .select({ lessonId: videoProgress.lessonId })
    .from(videoProgress)
    .innerJoin(lesson, eq(lesson.id, videoProgress.lessonId))
    .innerJoin(chapter, eq(chapter.id, lesson.chapterId))
    .where(
      and(
        eq(videoProgress.userId, userId),
        eq(chapter.courseId, courseId),
        isNull(lesson.deletedAt),
        isNull(chapter.deletedAt)
      )
    )
    .limit(1);
  return Boolean(videoHistory);
}

async function canReadCourse(
  query: any,
  userId: string,
  targetCourse: CourseAccessTarget,
  now: Date
) {
  if (targetCourse.accessPolicy === 'free') return true;
  return hasActiveCourseAccess(userId, targetCourse.id, now, query);
}

async function assertCourseContentAccess(
  query: any,
  userId: string,
  targetCourse: CourseAccessTarget,
  now: Date
) {
  if (!(await canReadCourse(query, userId, targetCourse, now))) {
    throw learningError(
      'COURSE_ACCESS_REQUIRED',
      '受限课程需要有效课程访问资格'
    );
  }
}

async function assertCourseProgressAccess(
  query: any,
  userId: string,
  targetCourse: CourseAccessTarget,
  now: Date
) {
  if (await canReadCourse(query, userId, targetCourse, now)) return;
  if (await hasCourseProgressHistory(query, userId, targetCourse.id)) return;
  throw learningError('COURSE_ACCESS_REQUIRED', '受限课程需要有效课程访问资格');
}

function courseListItem(
  targetCourse: CourseRecord,
  accessState: 'available' | 'historical'
) {
  return {
    id: targetCourse.id,
    title: targetCourse.title,
    category: targetCourse.category,
    excerpt: targetCourse.excerpt,
    coverAssetId: targetCourse.coverAssetId,
    accessPolicy: targetCourse.accessPolicy,
    accessState,
  };
}

export async function listLearnerCourses(
  userId: string,
  options: { page: number; pageSize: number },
  now = new Date()
) {
  return db().transaction(async (tx: any) => {
    const courses = await tx
      .select({
        id: course.id,
        title: course.title,
        category: course.category,
        excerpt: course.excerpt,
        coverAssetId: course.coverAssetId,
        accessPolicy: course.accessPolicy,
        isPublished: course.isPublished,
        deletedAt: course.deletedAt,
      })
      .from(course)
      .where(and(eq(course.isPublished, true), isNull(course.deletedAt)))
      .orderBy(asc(course.sortOrder), asc(course.id));

    const visible = [] as Array<ReturnType<typeof courseListItem>>;
    for (const targetCourse of courses as CourseRecord[]) {
      assertKnownAccessPolicy(targetCourse.accessPolicy);
      if (targetCourse.accessPolicy === 'free') {
        visible.push(courseListItem(targetCourse, 'available'));
        continue;
      }
      if (await hasActiveCourseAccess(userId, targetCourse.id, now, tx)) {
        visible.push(courseListItem(targetCourse, 'available'));
        continue;
      }
      if (await hasCourseProgressHistory(tx, userId, targetCourse.id)) {
        visible.push(courseListItem(targetCourse, 'historical'));
      }
    }

    return {
      items: visible.slice(
        (options.page - 1) * options.pageSize,
        options.page * options.pageSize
      ),
      total: visible.length,
    };
  });
}

export async function getLearnerCourse(
  userId: string,
  courseId: string,
  now = new Date()
) {
  return db().transaction(async (tx: any) => {
    const targetCourse = await getCourseOrThrow(tx, courseId);
    await assertCourseContentAccess(tx, userId, targetCourse, now);

    const chapters = await tx
      .select({
        id: chapter.id,
        title: chapter.title,
        sortOrder: chapter.sortOrder,
      })
      .from(chapter)
      .where(and(eq(chapter.courseId, courseId), isNull(chapter.deletedAt)))
      .orderBy(asc(chapter.sortOrder), asc(chapter.id));

    const lessons = chapters.length
      ? await tx
          .select({
            id: lesson.id,
            chapterId: lesson.chapterId,
            title: lesson.title,
            description: lesson.description,
            assignmentId: lesson.assignmentId,
            isRequired: lesson.isRequired,
            sortOrder: lesson.sortOrder,
          })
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

    const lessonsByChapter = new Map<string, any[]>();
    for (const item of lessons) {
      const items = lessonsByChapter.get(item.chapterId) || [];
      items.push({
        id: item.id,
        title: item.title,
        description: item.description,
        assignmentId: item.assignmentId,
        isRequired: item.isRequired,
        sortOrder: item.sortOrder,
      });
      lessonsByChapter.set(item.chapterId, items);
    }

    return {
      id: targetCourse.id,
      title: targetCourse.title,
      category: targetCourse.category,
      excerpt: targetCourse.excerpt,
      coverAssetId: targetCourse.coverAssetId,
      accessPolicy: targetCourse.accessPolicy,
      chapters: chapters.map((item: any) => ({
        id: item.id,
        title: item.title,
        sortOrder: item.sortOrder,
        lessons: lessonsByChapter.get(item.id) || [],
      })),
    };
  });
}

type LearnerLessonContext = {
  lessonId: string;
  chapterId: string;
  title: string;
  description: string | null;
  assignmentId: string | null;
  assignmentName: string | null;
  assignmentContentHtml: string | null;
  assignmentContentText: string | null;
  videoAssetId: string | null;
  durationSeconds: number | null;
  isRequired: boolean;
  sortOrder: number;
  courseId: string;
  accessPolicy: string;
  isPublished: boolean;
};

async function getLearnerLessonContext(query: any, lessonId: string) {
  const [context] = await query
    .select({
      lessonId: lesson.id,
      chapterId: lesson.chapterId,
      title: lesson.title,
      description: lesson.description,
      assignmentId: assignment.id,
      assignmentName: assignment.name,
      assignmentContentHtml: assignment.contentHtml,
      assignmentContentText: assignment.contentText,
      videoAssetId: lesson.videoAssetId,
      durationSeconds: mediaAsset.durationSeconds,
      isRequired: lesson.isRequired,
      sortOrder: lesson.sortOrder,
      courseId: course.id,
      accessPolicy: course.accessPolicy,
      isPublished: course.isPublished,
    })
    .from(lesson)
    .innerJoin(chapter, eq(chapter.id, lesson.chapterId))
    .innerJoin(course, eq(course.id, chapter.courseId))
    .leftJoin(
      assignment,
      and(eq(assignment.id, lesson.assignmentId), isNull(assignment.deletedAt))
    )
    .leftJoin(
      mediaAsset,
      and(eq(mediaAsset.id, lesson.videoAssetId), isNull(mediaAsset.deletedAt))
    )
    .where(
      and(
        eq(lesson.id, lessonId),
        isNull(lesson.deletedAt),
        isNull(chapter.deletedAt),
        isNull(course.deletedAt)
      )
    )
    .limit(1);

  if (!context) throw learningError('NOT_FOUND', '小节不存在');
  if (!context.isPublished) {
    throw learningError('COURSE_NOT_PUBLISHED', '课程尚未发布');
  }
  assertKnownAccessPolicy(context.accessPolicy);
  return context as LearnerLessonContext;
}

export async function getLearnerLesson(
  userId: string,
  lessonId: string,
  now = new Date()
) {
  return db().transaction(async (tx: any) => {
    const context = await getLearnerLessonContext(tx, lessonId);
    await assertCourseContentAccess(
      tx,
      userId,
      { id: context.courseId, accessPolicy: context.accessPolicy },
      now
    );

    return {
      id: context.lessonId,
      chapterId: context.chapterId,
      title: context.title,
      description: context.description,
      assignment: context.assignmentId
        ? {
            id: context.assignmentId,
            name: context.assignmentName,
            contentHtml: context.assignmentContentHtml,
            contentText: context.assignmentContentText,
          }
        : null,
      videoAssetId: context.videoAssetId,
      isRequired: context.isRequired,
      sortOrder: context.sortOrder,
    };
  });
}

function progressItem(input: {
  lessonId: string;
  completed: boolean | null;
  completedAt: Date | null;
  positionSeconds: number | null;
  durationSeconds: number | null;
  lastActivityAt: Date | null;
  videoUpdatedAt: Date | null;
}) {
  const lastActivityAt = input.lastActivityAt ?? input.videoUpdatedAt;
  return {
    lessonId: input.lessonId,
    completed: input.completed ?? false,
    completedAt: input.completedAt,
    positionSeconds: input.positionSeconds ?? 0,
    durationSeconds: input.durationSeconds,
    lastActivityAt,
    updatedAt: input.videoUpdatedAt ?? lastActivityAt,
  };
}

export async function updateLessonProgress(
  userId: string,
  lessonId: string,
  input: unknown,
  now = new Date()
) {
  const payload = assertProgressPayload(input);

  return db().transaction(async (tx: any) => {
    const context = await getLearnerLessonContext(tx, lessonId);
    await assertCourseContentAccess(
      tx,
      userId,
      { id: context.courseId, accessPolicy: context.accessPolicy },
      now
    );

    if (payload.positionSeconds !== undefined) {
      assertPositionWithinDuration(
        payload.positionSeconds,
        context.durationSeconds
      );
    }

    const [existingLessonProgress] = await tx
      .select()
      .from(lessonProgress)
      .where(
        and(
          eq(lessonProgress.userId, userId),
          eq(lessonProgress.lessonId, lessonId)
        )
      )
      .limit(1);
    const [existingVideoProgress] = await tx
      .select()
      .from(videoProgress)
      .where(
        and(
          eq(videoProgress.userId, userId),
          eq(videoProgress.lessonId, lessonId)
        )
      )
      .limit(1);

    const completed = mergeCompleted(
      existingLessonProgress?.completed ?? false,
      payload.completed
    );
    const completedAt = completed
      ? (existingLessonProgress?.completedAt ?? now)
      : (existingLessonProgress?.completedAt ?? null);

    if (existingLessonProgress) {
      await tx
        .update(lessonProgress)
        .set({ completed, completedAt, lastActivityAt: now })
        .where(
          and(
            eq(lessonProgress.userId, userId),
            eq(lessonProgress.lessonId, lessonId)
          )
        );
    } else {
      await tx.insert(lessonProgress).values({
        userId,
        lessonId,
        completed,
        completedAt,
        lastActivityAt: now,
      });
    }

    if (payload.positionSeconds !== undefined) {
      if (existingVideoProgress) {
        await tx
          .update(videoProgress)
          .set({
            positionSeconds: payload.positionSeconds,
            durationSeconds: context.durationSeconds,
            updatedAt: now,
          })
          .where(
            and(
              eq(videoProgress.userId, userId),
              eq(videoProgress.lessonId, lessonId)
            )
          );
      } else {
        await tx.insert(videoProgress).values({
          userId,
          lessonId,
          positionSeconds: payload.positionSeconds,
          durationSeconds: context.durationSeconds,
          updatedAt: now,
        });
      }
    }

    return progressItem({
      lessonId,
      completed,
      completedAt,
      positionSeconds:
        payload.positionSeconds ?? existingVideoProgress?.positionSeconds ?? 0,
      durationSeconds: context.durationSeconds,
      lastActivityAt: now,
      videoUpdatedAt:
        payload.positionSeconds === undefined
          ? (existingVideoProgress?.updatedAt ?? null)
          : now,
    });
  });
}

async function getCourseProgressCount(
  query: any,
  userId: string,
  courseId: string
) {
  const [result] = await query
    .select({ count: count() })
    .from(lesson)
    .innerJoin(chapter, eq(chapter.id, lesson.chapterId))
    .leftJoin(
      lessonProgress,
      and(
        eq(lessonProgress.lessonId, lesson.id),
        eq(lessonProgress.userId, userId)
      )
    )
    .leftJoin(
      videoProgress,
      and(
        eq(videoProgress.lessonId, lesson.id),
        eq(videoProgress.userId, userId)
      )
    )
    .where(
      and(
        eq(chapter.courseId, courseId),
        isNull(chapter.deletedAt),
        isNull(lesson.deletedAt),
        or(eq(lessonProgress.userId, userId), eq(videoProgress.userId, userId))
      )
    );
  return Number(result?.count || 0);
}

export async function listCourseProgress(input: {
  userId: string;
  courseId: string;
  page: number;
  pageSize: number;
  now?: Date;
}) {
  const now = input.now ?? new Date();
  return db().transaction(async (tx: any) => {
    const targetCourse = await getCourseOrThrow(tx, input.courseId);
    await assertCourseProgressAccess(tx, input.userId, targetCourse, now);

    const total = await getCourseProgressCount(
      tx,
      input.userId,
      input.courseId
    );
    const rows = await tx
      .select({
        lessonId: lesson.id,
        completed: lessonProgress.completed,
        completedAt: lessonProgress.completedAt,
        positionSeconds: videoProgress.positionSeconds,
        durationSeconds: mediaAsset.durationSeconds,
        lastActivityAt: lessonProgress.lastActivityAt,
        videoUpdatedAt: videoProgress.updatedAt,
      })
      .from(lesson)
      .innerJoin(chapter, eq(chapter.id, lesson.chapterId))
      .leftJoin(
        lessonProgress,
        and(
          eq(lessonProgress.lessonId, lesson.id),
          eq(lessonProgress.userId, input.userId)
        )
      )
      .leftJoin(
        videoProgress,
        and(
          eq(videoProgress.lessonId, lesson.id),
          eq(videoProgress.userId, input.userId)
        )
      )
      .leftJoin(
        mediaAsset,
        and(
          eq(mediaAsset.id, lesson.videoAssetId),
          isNull(mediaAsset.deletedAt)
        )
      )
      .where(
        and(
          eq(chapter.courseId, input.courseId),
          isNull(chapter.deletedAt),
          isNull(lesson.deletedAt),
          or(
            eq(lessonProgress.userId, input.userId),
            eq(videoProgress.userId, input.userId)
          )
        )
      )
      .orderBy(asc(chapter.sortOrder), asc(lesson.sortOrder), asc(lesson.id))
      .limit(input.pageSize)
      .offset((input.page - 1) * input.pageSize);

    return {
      items: rows.map((row: any) => progressItem(row)),
      total,
    };
  });
}
