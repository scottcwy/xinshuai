import {
  and,
  asc,
  count,
  desc,
  eq,
  inArray,
  isNull,
  or,
  sql,
  type SQL,
} from 'drizzle-orm';

import { db } from '@/core/db';
import {
  chapter,
  course,
  courseAccessGrant,
  courseVersion,
  lesson,
  lessonProgress,
  mediaAsset,
  submission,
  submissionReview,
  user,
  videoProgress,
} from '@/config/db/schema';
import {
  parsePublishedCourseSnapshot,
  type PublishedCourseSnapshot,
} from '@/modules/courses/lifecycle-service';

import type { AdminProgressStatus } from './policy';

export function progressQueryTimestamp(value: Date) {
  return value.toISOString();
}

type ProgressServiceError = Error & { code: string };

function progressError(code: string, message: string): ProgressServiceError {
  const error = new Error(message) as ProgressServiceError;
  error.code = code;
  return error;
}

function idList(ids: string[]) {
  if (ids.length === 0) return sql`NULL`;
  return sql.join(
    ids.map((id) => sql`${id}`),
    sql`, `
  );
}

function publishedFacts(snapshot: PublishedCourseSnapshot) {
  const lessons = snapshot.chapters.flatMap((item) => item.lessons);
  return {
    publishedLessonIds: lessons.map((item) => item.id),
    requiredLessonIds: lessons
      .filter((item) => item.isRequired)
      .map((item) => item.id),
    publishedAssignmentIds: [
      ...new Set(
        lessons.flatMap((item) =>
          item.assignments.map((binding) => binding.assignmentId)
        )
      ),
    ],
  };
}

async function getPublishedCourseForProgress(courseId: string) {
  const [row] = await db()
    .select({
      id: course.id,
      title: course.title,
      accessPolicy: course.accessPolicy,
      publishedVersionId: course.publishedVersionId,
      snapshotJson: courseVersion.snapshotJson,
    })
    .from(course)
    .leftJoin(courseVersion, eq(courseVersion.id, course.publishedVersionId))
    .where(and(eq(course.id, courseId), isNull(course.deletedAt)))
    .limit(1);
  if (!row) throw progressError('NOT_FOUND', '课程不存在');
  if (!row.publishedVersionId || !row.snapshotJson) {
    throw progressError('COURSE_NOT_PUBLISHED', '课程尚无已发布版本');
  }
  return {
    ...row,
    snapshot: parsePublishedCourseSnapshot(row.snapshotJson),
  };
}

function learnerExpressions(input: {
  courseId: string;
  accessPolicy: string;
  publishedLessonIds: string[];
  requiredLessonIds: string[];
  publishedAssignmentIds: string[];
  now: string;
}) {
  const lessonIds = idList(input.publishedLessonIds);
  const requiredLessonIds = idList(input.requiredLessonIds);
  const assignmentIds = idList(input.publishedAssignmentIds);

  const hasAccessFact = sql`EXISTS (
    SELECT 1 FROM ${courseAccessGrant} cag
    WHERE cag.user_id = ${user.id} AND cag.course_id = ${input.courseId}
  )`;
  const hasLessonFact = sql`EXISTS (
    SELECT 1 FROM ${lessonProgress} lp
    WHERE lp.user_id = ${user.id} AND lp.lesson_id IN (${lessonIds})
  )`;
  const hasVideoFact = sql`EXISTS (
    SELECT 1 FROM ${videoProgress} vp
    WHERE vp.user_id = ${user.id} AND vp.lesson_id IN (${lessonIds})
  )`;
  const hasSubmissionFact = sql`EXISTS (
    SELECT 1 FROM ${submission} s
    WHERE s.user_id = ${user.id} AND s.assignment_id IN (${assignmentIds})
  )`;
  const hasActivity = sql`(${hasLessonFact} OR ${hasVideoFact} OR ${hasSubmissionFact})`;

  const completedRequiredLessons = sql<number>`(
    SELECT COUNT(*) FROM ${lessonProgress} completed_lp
    WHERE completed_lp.user_id = ${user.id}
      AND completed_lp.completed = true
      AND completed_lp.lesson_id IN (${requiredLessonIds})
  )`;
  const pendingAssignments = sql<number>`(
    SELECT COUNT(*) FROM ${submission} latest_submission
    WHERE latest_submission.user_id = ${user.id}
      AND latest_submission.assignment_id IN (${assignmentIds})
      AND NOT EXISTS (
        SELECT 1 FROM ${submission} newer_submission
        WHERE newer_submission.user_id = latest_submission.user_id
          AND newer_submission.assignment_id = latest_submission.assignment_id
          AND newer_submission.attempt_no > latest_submission.attempt_no
      )
      AND NOT EXISTS (
        SELECT 1 FROM ${submissionReview} valid_review
        WHERE valid_review.submission_id = latest_submission.id
          AND valid_review.invalidated_at IS NULL
      )
  )`;
  const lastActivityAt = sql<Date | null>`(
    SELECT MAX(progress_activity.activity_at) AT TIME ZONE 'UTC' FROM (
      SELECT lp.last_activity_at AS activity_at FROM ${lessonProgress} lp
        WHERE lp.user_id = ${user.id} AND lp.lesson_id IN (${lessonIds})
      UNION ALL
      SELECT vp.updated_at AS activity_at FROM ${videoProgress} vp
        WHERE vp.user_id = ${user.id} AND vp.lesson_id IN (${lessonIds})
      UNION ALL
      SELECT s.submitted_at AS activity_at FROM ${submission} s
        WHERE s.user_id = ${user.id} AND s.assignment_id IN (${assignmentIds})
    ) progress_activity
  )`;
  // 课程级观看总进度：只统计已发布快照中绑定了视频资产且时长已知的小节，
  // 未观看小节 position 按 0 计入，结果为「累计观看位置 ÷ 累计视频时长」。
  const courseWatchPercent = sql<number | null>`(
    SELECT
      CASE
        WHEN SUM(course_asset.duration_seconds) > 0 THEN
          LEAST(
            100,
            ROUND(
              SUM(COALESCE(course_vp.position_seconds, 0)) * 100.0
                / SUM(course_asset.duration_seconds)
            )::int
          )
        ELSE NULL
      END
    FROM ${lesson} course_lesson
    INNER JOIN ${chapter} course_chapter ON course_chapter.id = course_lesson.chapter_id
    INNER JOIN ${mediaAsset} course_asset ON course_asset.id = course_lesson.video_asset_id
    LEFT JOIN ${videoProgress} course_vp
      ON course_vp.lesson_id = course_lesson.id AND course_vp.user_id = "user"."id"
    WHERE course_lesson.id IN (${lessonIds})
      AND course_chapter.course_id = ${input.courseId}
      AND course_lesson.deleted_at IS NULL
      AND course_asset.deleted_at IS NULL
      AND course_asset.duration_seconds > 0
  )`;
  const status = sql<AdminProgressStatus>`CASE
    WHEN ${pendingAssignments} > 0 THEN 'review_pending'
    WHEN NOT ${hasActivity} THEN 'not_started'
    WHEN ${input.requiredLessonIds.length} > 0
      AND ${completedRequiredLessons} >= ${input.requiredLessonIds.length}
      THEN 'completed'
    ELSE 'learning'
  END`;
  const activeAccess = sql`EXISTS (
    SELECT 1 FROM ${courseAccessGrant} active_grant
    WHERE active_grant.user_id = ${user.id}
      AND active_grant.course_id = ${input.courseId}
      AND active_grant.revoked_at IS NULL
      AND active_grant.starts_at <= ${input.now}
      AND active_grant.expires_at > ${input.now}
  )`;
  const accessState =
    input.accessPolicy === 'free'
      ? sql<'available'>`'available'`
      : sql<'available' | 'historical'>`CASE WHEN ${activeAccess}
          THEN 'available' ELSE 'historical' END`;

  return {
    candidate: sql`(${hasAccessFact} OR ${hasActivity})`,
    courseWatchPercent,
    completedRequiredLessons,
    pendingAssignments,
    lastActivityAt,
    status,
    accessState,
  };
}

export async function listAdminLearnerProgress(input: {
  courseId: string;
  page: number;
  pageSize: number;
  search: string;
  status: AdminProgressStatus | null;
  now?: Date;
}) {
  const targetCourse = await getPublishedCourseForProgress(input.courseId);
  const facts = publishedFacts(targetCourse.snapshot);
  const expressions = learnerExpressions({
    courseId: input.courseId,
    accessPolicy: targetCourse.snapshot.accessPolicy,
    ...facts,
    now: progressQueryTimestamp(input.now || new Date()),
  });
  const conditions: SQL[] = [expressions.candidate];
  if (input.search) {
    const pattern = `%${input.search.toLowerCase()}%`;
    conditions.push(
      or(
        sql`lower(${user.name}) like ${pattern}`,
        sql`lower(${user.email}) like ${pattern}`
      ) as SQL
    );
  }
  if (input.status) conditions.push(eq(expressions.status, input.status));
  const where = and(...conditions);

  const [totalRow] = await db()
    .select({ value: count() })
    .from(user)
    .where(where);
  const rows = await db()
    .select({
      userId: user.id,
      learnerName: user.name,
      learnerEmail: user.email,
      completedRequiredLessons: expressions.completedRequiredLessons,
      pendingAssignments: expressions.pendingAssignments,
      lastActivityAt: expressions.lastActivityAt,
      courseWatchPercent: expressions.courseWatchPercent,
      status: expressions.status,
      accessState: expressions.accessState,
    })
    .from(user)
    .where(where)
    .orderBy(
      asc(
        sql`case when ${expressions.lastActivityAt} is null then 1 else 0 end`
      ),
      desc(expressions.lastActivityAt),
      asc(user.id)
    )
    .limit(input.pageSize)
    .offset((input.page - 1) * input.pageSize);

  return {
    items: rows.map((row: any) => ({
      ...row,
      courseId: targetCourse.id,
      courseTitle: targetCourse.snapshot.title || targetCourse.title,
      requiredLessons: facts.requiredLessonIds.length,
      completedRequiredLessons: Number(row.completedRequiredLessons || 0),
      pendingAssignments: Number(row.pendingAssignments || 0),
      courseWatchPercent:
        row.courseWatchPercent === null || row.courseWatchPercent === undefined
          ? null
          : Number(row.courseWatchPercent),
    })),
    total: Number(totalRow?.value || 0),
  };
}

export type AdminLearnerLessonProgressItem = {
  lessonId: string;
  title: string;
  isRequired: boolean;
  completed: boolean;
  completedAt: Date | null;
  positionSeconds: number;
  durationSeconds: number | null;
  watchPercent: number | null;
  lastActivityAt: Date | null;
  videoUpdatedAt: Date | null;
  chapterId: string;
  chapterTitle: string;
};

export function lessonProgressDetailItem(input: {
  lessonId: string;
  title: string;
  isRequired: boolean;
  completed: boolean | null;
  completedAt: Date | null;
  positionSeconds: number | null;
  durationSeconds: number | null;
  lastActivityAt: Date | null;
  videoUpdatedAt: Date | null;
  chapterId: string;
  chapterTitle: string;
}): AdminLearnerLessonProgressItem {
  const positionSeconds = input.positionSeconds ?? 0;
  const watchPercent =
    input.durationSeconds !== null && input.durationSeconds > 0
      ? Math.min(
          100,
          Math.round((positionSeconds / input.durationSeconds) * 100)
        )
      : null;
  return {
    lessonId: input.lessonId,
    title: input.title,
    isRequired: input.isRequired,
    completed: input.completed ?? false,
    completedAt: input.completedAt,
    positionSeconds,
    durationSeconds: input.durationSeconds,
    watchPercent,
    lastActivityAt: input.lastActivityAt ?? input.videoUpdatedAt,
    videoUpdatedAt: input.videoUpdatedAt,
    chapterId: input.chapterId,
    chapterTitle: input.chapterTitle,
  };
}

/**
 * 后台按学员查看某已发布课程的逐节观看明细（只读）。
 * 小节集合取自课程已发布快照，未观看小节同样返回；排序固定为
 * chapter.sortOrder / lesson.sortOrder / lesson.id。
 */
export async function listAdminLearnerLessonProgress(input: {
  userId: string;
  courseId: string;
  page: number;
  pageSize: number;
  now?: Date;
}) {
  const targetCourse = await getPublishedCourseForProgress(input.courseId);
  const facts = publishedFacts(targetCourse.snapshot);
  const expressions = learnerExpressions({
    courseId: input.courseId,
    accessPolicy: targetCourse.snapshot.accessPolicy,
    ...facts,
    now: progressQueryTimestamp(input.now || new Date()),
  });

  // 沿用列表接口的 candidate 表达式：目标学员必须存在该课程的访问资格或
  // 学习/提交活动事实，否则视为不可枚举，返回 404。
  const [candidate] = await db()
    .select({ id: user.id })
    .from(user)
    .where(and(eq(user.id, input.userId), expressions.candidate))
    .limit(1);
  if (!candidate) {
    throw progressError('NOT_FOUND', '学员不存在或没有该课程的访问事实');
  }

  if (facts.publishedLessonIds.length === 0) {
    return { items: [], total: 0 };
  }
  const lessonScope = and(
    eq(chapter.courseId, input.courseId),
    inArray(lesson.id, facts.publishedLessonIds),
    isNull(chapter.deletedAt),
    isNull(lesson.deletedAt)
  );

  const [totalRow] = await db()
    .select({ value: count() })
    .from(lesson)
    .innerJoin(chapter, eq(chapter.id, lesson.chapterId))
    .where(lessonScope);
  const rows = await db()
    .select({
      lessonId: lesson.id,
      title: lesson.title,
      isRequired: lesson.isRequired,
      completed: lessonProgress.completed,
      completedAt: lessonProgress.completedAt,
      positionSeconds: videoProgress.positionSeconds,
      durationSeconds: mediaAsset.durationSeconds,
      lastActivityAt: lessonProgress.lastActivityAt,
      videoUpdatedAt: videoProgress.updatedAt,
      chapterId: chapter.id,
      chapterTitle: chapter.title,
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
      and(eq(mediaAsset.id, lesson.videoAssetId), isNull(mediaAsset.deletedAt))
    )
    .where(lessonScope)
    .orderBy(asc(chapter.sortOrder), asc(lesson.sortOrder), asc(lesson.id))
    .limit(input.pageSize)
    .offset((input.page - 1) * input.pageSize);

  return {
    items: rows.map((row: any) => lessonProgressDetailItem(row)),
    total: Number(totalRow?.value || 0),
  };
}
