import { and, count, eq, inArray, isNull, sql, type SQL } from 'drizzle-orm';

import { matchPermission } from '@/core/auth/rbac';
import { db } from '@/core/db';
import {
  assignment,
  chapter,
  course,
  courseAccessGrant,
  courseOrder,
  courseTeacher,
  inquiry,
  lesson,
  lessonProgress,
  mediaJob,
  submission,
  submissionReview,
  systemAlert,
  user,
  videoProgress,
} from '@/config/db/schema';

const ACTIVE_LEARNER_WINDOW_DAYS = 30;

export function dashboardActiveSince(now: Date) {
  return new Date(
    now.getTime() - ACTIVE_LEARNER_WINDOW_DAYS * 24 * 60 * 60 * 1000
  ).toISOString();
}

export type DashboardOverview = {
  pendingReviews: number | null;
  unreadInquiries: number | null;
  failedMediaJobs: number | null;
  unresolvedAlerts: number | null;
  courses: {
    total: number;
    published: number;
    unpublished: number;
  } | null;
  learners: {
    total: number;
    activeLast30Days: number;
  } | null;
  orders: {
    total: number;
    pending: number;
  } | null;
};

type DashboardOverviewInput = {
  userId: string;
  isAdmin: boolean;
  permissionCodes: string[];
  now?: Date;
};

function canRead(permissionCodes: string[], permission: string) {
  return matchPermission(permission, permissionCodes);
}

function scopedCondition(
  column: any,
  courseIds: string[],
  isAdmin: boolean
): SQL | undefined {
  if (isAdmin) return undefined;
  if (courseIds.length === 0) return sql`1 = 0`;
  return inArray(column, courseIds);
}

function aliasScope(
  alias: SQL,
  columnName: 'id' | 'course_id',
  courseIds: string[],
  isAdmin: boolean
) {
  if (isAdmin) return sql``;
  if (courseIds.length === 0) return sql`AND 1 = 0`;
  return sql`AND ${alias}.${sql.raw(columnName)} IN (${sql.join(
    courseIds.map((courseId) => sql`${courseId}`),
    sql`, `
  )})`;
}

export async function getManagedCourseIds(userId: string, isAdmin: boolean) {
  if (isAdmin) return [];
  const rows = await db()
    .select({ courseId: courseTeacher.courseId })
    .from(courseTeacher)
    .where(eq(courseTeacher.teacherUserId, userId));
  return rows.map((row: { courseId: string }) => row.courseId);
}

async function countRows(table: any, condition?: SQL) {
  const query = db().select({ value: count() }).from(table);
  const [row] = condition ? await query.where(condition) : await query;
  return Number(row?.value || 0);
}

async function countPendingReviews(courseIds: string[], isAdmin: boolean) {
  const conditions: SQL[] = [
    isNull(course.deletedAt),
    sql`NOT EXISTS (
          SELECT 1
          FROM ${submission} newer
          WHERE newer.assignment_id = ${submission.assignmentId}
            AND newer.user_id = ${submission.userId}
            AND newer.attempt_no > ${submission.attemptNo}
        )`,
    sql`NOT EXISTS (
          SELECT 1
          FROM ${submissionReview} sr
          WHERE sr.submission_id = ${submission.id}
            AND sr.invalidated_at IS NULL
        )`,
  ];
  const scope = scopedCondition(assignment.courseId, courseIds, isAdmin);
  if (scope) conditions.push(scope);
  const [row] = await db()
    .select({ value: count() })
    .from(submission)
    .innerJoin(assignment, eq(submission.assignmentId, assignment.id))
    .innerJoin(course, eq(assignment.courseId, course.id))
    .where(and(...conditions));
  return Number(row?.value || 0);
}

async function getCourseSummary(courseIds: string[], isAdmin: boolean) {
  const conditions: SQL[] = [isNull(course.deletedAt)];
  const scope = scopedCondition(course.id, courseIds, isAdmin);
  if (scope) conditions.push(scope);
  const [row] = await db()
    .select({
      total: count(),
      published:
        sql<number>`coalesce(sum(case when ${course.isPublished} then 1 else 0 end), 0)`.mapWith(
          Number
        ),
    })
    .from(course)
    .where(and(...conditions));
  const total = Number(row?.total || 0);
  const published = Number(row?.published || 0);
  return { total, published, unpublished: total - published };
}

async function getLearnerSummary(
  courseIds: string[],
  isAdmin: boolean,
  now: Date
) {
  const accessScope = aliasScope(
    sql.raw('cag'),
    'course_id',
    courseIds,
    isAdmin
  );
  const lessonScope = aliasScope(sql.raw('c'), 'id', courseIds, isAdmin);
  const submissionScope = aliasScope(
    sql.raw('a'),
    'course_id',
    courseIds,
    isAdmin
  );
  const activeSince = dashboardActiveSince(now);
  const hasLearnerFact = sql`EXISTS (
        SELECT 1 FROM ${courseAccessGrant} cag
        WHERE cag.user_id = ${user.id} ${accessScope}
      ) OR EXISTS (
        SELECT 1 FROM ${lessonProgress} lp
          INNER JOIN ${lesson} l ON l.id = lp.lesson_id
          INNER JOIN ${chapter} ch ON ch.id = l.chapter_id
          INNER JOIN ${course} c ON c.id = ch.course_id
        WHERE lp.user_id = ${user.id}
          AND c.deleted_at IS NULL ${lessonScope}
      ) OR EXISTS (
        SELECT 1 FROM ${videoProgress} vp
          INNER JOIN ${lesson} l ON l.id = vp.lesson_id
          INNER JOIN ${chapter} ch ON ch.id = l.chapter_id
          INNER JOIN ${course} c ON c.id = ch.course_id
        WHERE vp.user_id = ${user.id}
          AND c.deleted_at IS NULL ${lessonScope}
      ) OR EXISTS (
        SELECT 1 FROM ${submission} s
          INNER JOIN ${assignment} a ON a.id = s.assignment_id
          INNER JOIN ${course} c ON c.id = a.course_id
        WHERE s.user_id = ${user.id}
          AND c.deleted_at IS NULL ${submissionScope}
      )`;
  const hasRecentActivity = sql`EXISTS (
        SELECT 1 FROM ${lessonProgress} lp
          INNER JOIN ${lesson} l ON l.id = lp.lesson_id
          INNER JOIN ${chapter} ch ON ch.id = l.chapter_id
          INNER JOIN ${course} c ON c.id = ch.course_id
        WHERE lp.user_id = ${user.id}
          AND c.deleted_at IS NULL
          AND lp.last_activity_at >= ${activeSince} ${lessonScope}
      ) OR EXISTS (
        SELECT 1 FROM ${videoProgress} vp
          INNER JOIN ${lesson} l ON l.id = vp.lesson_id
          INNER JOIN ${chapter} ch ON ch.id = l.chapter_id
          INNER JOIN ${course} c ON c.id = ch.course_id
        WHERE vp.user_id = ${user.id}
          AND c.deleted_at IS NULL
          AND vp.updated_at >= ${activeSince} ${lessonScope}
      ) OR EXISTS (
        SELECT 1 FROM ${submission} s
          INNER JOIN ${assignment} a ON a.id = s.assignment_id
          INNER JOIN ${course} c ON c.id = a.course_id
        WHERE s.user_id = ${user.id}
          AND c.deleted_at IS NULL
          AND s.submitted_at >= ${activeSince} ${submissionScope}
      )`;
  const [row] = await db()
    .select({
      total: count(),
      activeLast30Days:
        sql<number>`coalesce(sum(case when ${hasRecentActivity} then 1 else 0 end), 0)`.mapWith(
          Number
        ),
    })
    .from(user)
    .where(hasLearnerFact);
  return {
    total: Number(row?.total || 0),
    activeLast30Days: Number(row?.activeLast30Days || 0),
  };
}

async function getOrderSummary() {
  const [row] = await db()
    .select({
      total: count(),
      pending:
        sql<number>`coalesce(sum(case when ${courseOrder.status} = 'pending' then 1 else 0 end), 0)`.mapWith(
          Number
        ),
    })
    .from(courseOrder);
  return {
    total: Number(row?.total || 0),
    pending: Number(row?.pending || 0),
  };
}

export async function getDashboardOverview(
  input: DashboardOverviewInput
): Promise<DashboardOverview> {
  const managedCourseIds = await getManagedCourseIds(
    input.userId,
    input.isAdmin
  );
  const now = input.now || new Date();
  const permissions = input.permissionCodes;

  const [
    pendingReviews,
    unreadInquiries,
    failedMediaJobs,
    unresolvedAlerts,
    courses,
    learners,
    orders,
  ] = await Promise.all([
    canRead(permissions, 'submissions.read')
      ? countPendingReviews(managedCourseIds, input.isAdmin)
      : null,
    canRead(permissions, 'inquiries.read')
      ? countRows(
          inquiry,
          and(eq(inquiry.isRead, false), isNull(inquiry.deletedAt))
        )
      : null,
    canRead(permissions, 'media.read')
      ? countRows(mediaJob, eq(mediaJob.status, 'failed'))
      : null,
    canRead(permissions, 'alerts.read')
      ? countRows(systemAlert, eq(systemAlert.status, 'open'))
      : null,
    canRead(permissions, 'courses.read')
      ? getCourseSummary(managedCourseIds, input.isAdmin)
      : null,
    canRead(permissions, 'progress.read')
      ? getLearnerSummary(managedCourseIds, input.isAdmin, now)
      : null,
    canRead(permissions, 'course-orders.read') && input.isAdmin
      ? getOrderSummary()
      : null,
  ]);

  return {
    pendingReviews,
    unreadInquiries,
    failedMediaJobs,
    unresolvedAlerts,
    courses,
    learners,
    orders,
  };
}
