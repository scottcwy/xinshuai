import { and, asc, count, eq, inArray, isNull, or, sql } from 'drizzle-orm';

import { db } from '@/core/db';
import {
  assignmentVersion,
  assignmentVersionAttachment,
  chapter,
  course,
  courseVersion,
  lesson,
  lessonProgress,
  mediaAsset,
  videoProgress,
} from '@/config/db/schema';
import {
  serializeDocToHtml,
  serializeDocToText,
} from '@/modules/assignments/policy';
import {
  getCourseElapsedDays,
  hasActiveCourseAccess,
  isCourseChapterUnlocked,
  listAllCourseAccessGrants,
} from '@/modules/course-access/service';
import {
  findPublishedAssignmentInSnapshot,
  loadPublishedCourseSnapshot,
  loadPublishedLessonContext,
  type PublishedChapter,
} from '@/modules/courses/lifecycle-service';
import {
  publicImageMap,
  requirePublicImage,
  type PublicImage,
} from '@/modules/public-content/media';
import { computeChapterUnlock, parseUnlockDay } from '@/lib/course-unlock';

import { assertPositionWithinDuration, assertProgressPayload } from './policy';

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
  courseVersionId: string;
  isCurrentCourseVersion: boolean;
  chapters: PublishedChapter[];
};

type CourseAccessTarget = Pick<CourseRecord, 'id' | 'accessPolicy'>;

function assertKnownAccessPolicy(accessPolicy: string) {
  if (accessPolicy !== 'free' && accessPolicy !== 'restricted') {
    throw learningError('COURSE_ACCESS_POLICY_INVALID', '课程访问策略无效');
  }
}

async function getCourseOrThrow(query: any, courseId: string) {
  const published = await loadPublishedCourseSnapshot(query, courseId);
  const targetCourse = {
    ...published.snapshot,
    accessPolicy: published.currentAccessPolicy,
    courseVersionId: published.versionId,
    isCurrentCourseVersion: published.isCurrentVersion,
    isPublished: true,
    deletedAt: null,
  };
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
  accessState: 'available' | 'historical',
  coverImage: PublicImage | null
) {
  return {
    id: targetCourse.id,
    title: targetCourse.title,
    category: targetCourse.category,
    excerpt: targetCourse.excerpt,
    coverImage,
    accessPolicy: targetCourse.accessPolicy,
    courseVersionId: targetCourse.courseVersionId,
    isCurrentCourseVersion: true,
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
        id: courseVersion.courseId,
        title: courseVersion.title,
        category: courseVersion.category,
        excerpt: courseVersion.excerpt,
        coverAssetId: courseVersion.coverAssetId,
        accessPolicy: courseVersion.accessPolicy,
        courseVersionId: courseVersion.id,
        isPublished: course.isPublished,
        deletedAt: course.deletedAt,
      })
      .from(course)
      .innerJoin(courseVersion, eq(courseVersion.id, course.publishedVersionId))
      .where(and(eq(course.isPublished, true), isNull(course.deletedAt)))
      .orderBy(asc(courseVersion.sortOrder), asc(courseVersion.courseId));

    const visible = [] as Array<
      CourseRecord & { accessState: 'available' | 'historical' }
    >;
    for (const targetCourse of courses as CourseRecord[]) {
      assertKnownAccessPolicy(targetCourse.accessPolicy);
      if (targetCourse.accessPolicy === 'free') {
        visible.push({ ...targetCourse, accessState: 'available' });
        continue;
      }
      if (await hasActiveCourseAccess(userId, targetCourse.id, now, tx)) {
        visible.push({ ...targetCourse, accessState: 'available' });
        continue;
      }
      if (await hasCourseProgressHistory(tx, userId, targetCourse.id)) {
        visible.push({ ...targetCourse, accessState: 'historical' });
      }
    }

    const images = await publicImageMap(
      tx,
      visible
        .map((course) => course.coverAssetId)
        .filter((id): id is string => Boolean(id))
    );

    return {
      items: visible
        .slice(
          (options.page - 1) * options.pageSize,
          options.page * options.pageSize
        )
        .map((course) =>
          courseListItem(
            course,
            course.accessState,
            requirePublicImage(images, course.coverAssetId)
          )
        ),
      total: visible.length,
    };
  });
}

export async function getLearnerCourse(
  userId: string,
  courseId: string,
  now = new Date(),
  courseVersionId?: string
) {
  return db().transaction(async (tx: any) => {
    const published = await loadPublishedCourseSnapshot(
      tx,
      courseId,
      courseVersionId
    );
    const targetCourse = {
      ...published.snapshot,
      accessPolicy: published.currentAccessPolicy,
      courseVersionId: published.versionId,
      isCurrentCourseVersion: published.isCurrentVersion,
      isPublished: true,
      deletedAt: null,
    } as CourseRecord;
    assertKnownAccessPolicy(targetCourse.accessPolicy);
    await assertCourseContentAccess(tx, userId, targetCourse, now);

    const grants =
      targetCourse.accessPolicy === 'restricted'
        ? await listAllCourseAccessGrants(tx, userId, courseId)
        : [];
    const images = await publicImageMap(
      tx,
      targetCourse.coverAssetId ? [targetCourse.coverAssetId] : []
    );

    return {
      id: targetCourse.id,
      title: targetCourse.title,
      category: targetCourse.category,
      excerpt: targetCourse.excerpt,
      coverImage: requirePublicImage(images, targetCourse.coverAssetId),
      accessPolicy: targetCourse.accessPolicy,
      courseVersionId: targetCourse.courseVersionId,
      isCurrentCourseVersion: targetCourse.isCurrentCourseVersion,
      chapters: targetCourse.chapters.map((item: any) => {
        const unlockDay = parseUnlockDay(item.unlockDay);
        const unlock =
          targetCourse.accessPolicy === 'free'
            ? { unlockState: 'unlocked' as const, unlockAt: null }
            : computeChapterUnlock(grants, unlockDay, now);
        const locked = unlock.unlockState === 'locked';
        return {
          id: item.id,
          title: item.title,
          sortOrder: item.sortOrder,
          unlockDay,
          unlockAt: unlock.unlockAt,
          unlockState: locked ? ('locked' as const) : ('unlocked' as const),
          lessons: locked
            ? item.lessons.map((publishedLesson: any) => ({
                id: publishedLesson.id,
                title: publishedLesson.title,
              }))
            : item.lessons.map((publishedLesson: any) => ({
                id: publishedLesson.id,
                title: publishedLesson.title,
                description: publishedLesson.description,
                assignmentIds: publishedLesson.assignments.map(
                  (binding: any) => binding.assignmentId
                ),
                isRequired: publishedLesson.isRequired,
                sortOrder: publishedLesson.sortOrder,
              })),
        };
      }),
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
  courseVersionId: string;
  isCurrentCourseVersion: boolean;
  accessPolicy: string;
  chapterUnlockDay: number;
  isPublished: boolean;
  assignments: Array<{
    id: string;
    versionId: string;
    name: string;
    contentDoc: unknown;
    contentHtml: string;
    contentText: string;
    attachments: Array<{
      id: string;
      type: string;
      title: string | null;
      sortOrder: number;
    }>;
  }>;
};

async function assertLessonUnlocked(
  query: any,
  userId: string,
  context: Pick<
    LearnerLessonContext,
    'accessPolicy' | 'courseId' | 'chapterUnlockDay'
  >,
  now: Date
) {
  if (context.accessPolicy !== 'restricted') return;
  const elapsedDays = await getCourseElapsedDays(
    query,
    userId,
    context.courseId,
    now
  );
  if (!isCourseChapterUnlocked(context.chapterUnlockDay, elapsedDays)) {
    throw learningError('LESSON_LOCKED', '章节尚未解锁');
  }
}

async function getLearnerLessonContext(
  query: any,
  lessonId: string,
  courseVersionId?: string
) {
  const { published, lesson: publishedLesson } =
    await loadPublishedLessonContext(query, lessonId, courseVersionId);
  const [asset] = publishedLesson.videoAssetId
    ? await query
        .select({ durationSeconds: mediaAsset.durationSeconds })
        .from(mediaAsset)
        .where(
          and(
            eq(mediaAsset.id, publishedLesson.videoAssetId),
            isNull(mediaAsset.deletedAt)
          )
        )
        .limit(1)
    : [null];
  const publishedAssignments = publishedLesson.assignments.map((binding) =>
    findPublishedAssignmentInSnapshot(
      published,
      binding.assignmentId,
      publishedLesson.id
    )
  );
  const versionIds = publishedAssignments.map(
    (binding) => binding.assignmentVersionId
  );
  const versions = versionIds.length
    ? await query
        .select({
          id: assignmentVersion.id,
          name: assignmentVersion.name,
          contentDoc: assignmentVersion.contentDoc,
          documentSchemaVersion: assignmentVersion.documentSchemaVersion,
        })
        .from(assignmentVersion)
        .where(inArray(assignmentVersion.id, versionIds))
    : [];
  const versionById = new Map<string, (typeof versions)[number]>(
    versions.map((item: any) => [item.id, item])
  );
  const attachmentRows = versionIds.length
    ? await query
        .select({
          id: assignmentVersionAttachment.id,
          assignmentVersionId: assignmentVersionAttachment.assignmentVersionId,
          type: assignmentVersionAttachment.type,
          title: assignmentVersionAttachment.title,
          sortOrder: assignmentVersionAttachment.sortOrder,
        })
        .from(assignmentVersionAttachment)
        .innerJoin(
          mediaAsset,
          and(
            eq(mediaAsset.id, assignmentVersionAttachment.assetId),
            eq(mediaAsset.status, 'ready'),
            isNull(mediaAsset.deletedAt)
          )
        )
        .where(
          inArray(assignmentVersionAttachment.assignmentVersionId, versionIds)
        )
        .orderBy(
          asc(assignmentVersionAttachment.sortOrder),
          asc(assignmentVersionAttachment.id)
        )
    : [];
  const attachmentsByVersion = new Map<string, typeof attachmentRows>();
  for (const attachment of attachmentRows) {
    const current =
      attachmentsByVersion.get(attachment.assignmentVersionId) || [];
    current.push(attachment);
    attachmentsByVersion.set(attachment.assignmentVersionId, current);
  }
  const assignments = publishedAssignments.map((binding) => {
    const version = versionById.get(binding.assignmentVersionId);
    if (!version) {
      throw learningError('ASSIGNMENT_NOT_FOUND', '作业发布版本不存在');
    }
    return {
      id: binding.assignmentId,
      versionId: binding.assignmentVersionId,
      name: version.name,
      contentDoc: version.contentDoc,
      contentHtml: serializeDocToHtml(version.contentDoc),
      contentText: serializeDocToText(version.contentDoc),
      attachments:
        attachmentsByVersion
          .get(binding.assignmentVersionId)
          ?.map(
            (item: {
              id: string;
              type: string;
              title: string | null;
              sortOrder: number;
            }) => ({
              id: item.id,
              type: item.type,
              title: item.title,
              sortOrder: item.sortOrder,
            })
          ) || [],
    };
  });
  return {
    lessonId: publishedLesson.id,
    chapterId: publishedLesson.chapterId,
    title: publishedLesson.title,
    description: publishedLesson.description,
    assignmentId: assignments[0]?.id ?? null,
    assignmentName: assignments[0]?.name ?? null,
    assignmentContentHtml: assignments[0]?.contentHtml ?? null,
    assignmentContentText: assignments[0]?.contentText ?? null,
    videoAssetId: publishedLesson.videoAssetId,
    durationSeconds: asset?.durationSeconds ?? null,
    isRequired: publishedLesson.isRequired,
    sortOrder: publishedLesson.sortOrder,
    courseId: publishedLesson.courseId,
    courseVersionId: publishedLesson.courseVersionId,
    isCurrentCourseVersion: published.isCurrentVersion,
    accessPolicy: publishedLesson.accessPolicy,
    chapterUnlockDay: publishedLesson.chapterUnlockDay,
    isPublished: true,
    assignments,
  } as LearnerLessonContext;
}

export async function getLearnerLesson(
  userId: string,
  lessonId: string,
  now = new Date(),
  courseVersionId?: string
) {
  return db().transaction(async (tx: any) => {
    const context = await getLearnerLessonContext(
      tx,
      lessonId,
      courseVersionId
    );
    await assertCourseContentAccess(
      tx,
      userId,
      { id: context.courseId, accessPolicy: context.accessPolicy },
      now
    );
    await assertLessonUnlocked(tx, userId, context, now);

    return {
      id: context.lessonId,
      chapterId: context.chapterId,
      title: context.title,
      description: context.description,
      courseVersionId: context.courseVersionId,
      isCurrentCourseVersion: context.isCurrentCourseVersion,
      assignments: context.assignments,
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
    await assertLessonUnlocked(tx, userId, context, now);

    if (payload.positionSeconds !== undefined) {
      assertPositionWithinDuration(
        payload.positionSeconds,
        context.durationSeconds
      );
    }

    // R5：completed 支持三态——true 标记完成、false 显式取消完成、undefined
    // (position-only) 保持既有完成态不变（普通进度上报不得回退完成态）。
    const completedInput = payload.completed;
    const completedTrue = completedInput === true;
    const completedFalse = completedInput === false;
    const completedAtParam = sql.param(now, lessonProgress.completedAt);
    await tx
      .insert(lessonProgress)
      .values({
        userId,
        lessonId,
        completed: completedTrue,
        completedAt: completedTrue ? now : null,
        lastActivityAt: now,
      })
      .onConflictDoUpdate({
        target: [lessonProgress.userId, lessonProgress.lessonId],
        set: {
          completed: completedFalse
            ? sql`false`
            : sql`${lessonProgress.completed} OR ${completedTrue}`,
          completedAt: completedFalse
            ? null
            : sql`CASE
              WHEN ${lessonProgress.completed} THEN ${lessonProgress.completedAt}
              WHEN ${completedTrue} THEN ${completedAtParam}
              ELSE ${lessonProgress.completedAt}
            END`,
          lastActivityAt: now,
        },
      });

    if (payload.positionSeconds !== undefined) {
      await tx
        .insert(videoProgress)
        .values({
          userId,
          lessonId,
          positionSeconds: payload.positionSeconds,
          durationSeconds: context.durationSeconds,
          updatedAt: now,
        })
        .onConflictDoUpdate({
          target: [videoProgress.userId, videoProgress.lessonId],
          set: {
            positionSeconds: payload.positionSeconds,
            durationSeconds: context.durationSeconds,
            updatedAt: now,
          },
        });
    }

    const [savedLessonProgress] = await tx
      .select()
      .from(lessonProgress)
      .where(
        and(
          eq(lessonProgress.userId, userId),
          eq(lessonProgress.lessonId, lessonId)
        )
      )
      .limit(1);
    const [savedVideoProgress] = await tx
      .select()
      .from(videoProgress)
      .where(
        and(
          eq(videoProgress.userId, userId),
          eq(videoProgress.lessonId, lessonId)
        )
      )
      .limit(1);

    return progressItem({
      lessonId,
      completed: savedLessonProgress?.completed ?? completedTrue,
      completedAt: savedLessonProgress?.completedAt ?? null,
      positionSeconds:
        payload.positionSeconds ?? savedVideoProgress?.positionSeconds ?? 0,
      durationSeconds: context.durationSeconds,
      lastActivityAt: savedLessonProgress?.lastActivityAt ?? now,
      videoUpdatedAt: savedVideoProgress?.updatedAt ?? null,
    });
  });
}

async function getCourseProgressCount(
  query: any,
  userId: string,
  courseId: string,
  publishedLessonIds: string[]
) {
  if (publishedLessonIds.length === 0) return 0;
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
        inArray(lesson.id, publishedLessonIds),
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

    const publishedLessonIds = targetCourse.chapters.flatMap((item: any) =>
      item.lessons.map((publishedLesson: any) => publishedLesson.id)
    );
    const total = await getCourseProgressCount(
      tx,
      input.userId,
      input.courseId,
      publishedLessonIds
    );
    if (publishedLessonIds.length === 0) return { items: [], total: 0 };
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
          inArray(lesson.id, publishedLessonIds),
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
