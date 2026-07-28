import {
  and,
  asc,
  count,
  desc,
  eq,
  isNull,
  or,
  sql,
  type SQL,
} from 'drizzle-orm';

import { db } from '@/core/db';
import {
  course,
  courseAccessGrant,
  courseVersion,
  lessonProgress,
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
    SELECT MAX(progress_activity.activity_at) FROM (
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
    })),
    total: Number(totalRow?.value || 0),
  };
}
