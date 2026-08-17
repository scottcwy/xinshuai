import { and, asc, count, desc, eq, isNull } from 'drizzle-orm';

import { db } from '@/core/db';
import { auditLog, course, courseAccessGrant, user } from '@/config/db/schema';
import { isValidAccessDays } from '@/lib/access-days';
import { getUuid } from '@/lib/hash';

import {
  assertCourseAccessGrantSourceId,
  assertCourseAccessGrantSourceType,
} from './policy';

const DAY_MS = 24 * 60 * 60 * 1000;
const MAX_REASON_LENGTH = 2_000;

type GrantLifecycleError = Error & { code: string };

function grantError(code: string, message: string): GrantLifecycleError {
  const error = new Error(message) as GrantLifecycleError;
  error.code = code;
  return error;
}

export type GrantAuditContext = {
  ip?: string | null;
  userAgent?: string | null;
};

function assertReason(value: unknown) {
  if (
    typeof value !== 'string' ||
    !value.trim() ||
    value.trim().length > MAX_REASON_LENGTH
  ) {
    throw grantError(
      'COURSE_ACCESS_GRANT_INVALID',
      '资格原因不能为空且不能超过 2000 个字符'
    );
  }
  return value.trim();
}

function assertDays(value: unknown) {
  if (!isValidAccessDays(value)) {
    throw grantError('COURSE_ACCESS_GRANT_INVALID', 'days 必须是有效的正整数');
  }
  return value;
}

async function getRestrictedCourseOrThrow(query: any, courseId: string) {
  const [targetCourse] = await query
    .select({
      id: course.id,
      accessPolicy: course.accessPolicy,
      deletedAt: course.deletedAt,
    })
    .from(course)
    .where(eq(course.id, courseId))
    .limit(1);

  if (!targetCourse || targetCourse.deletedAt) {
    throw grantError('NOT_FOUND', '课程不存在');
  }
  if (targetCourse.accessPolicy !== 'restricted') {
    throw grantError(
      'COURSE_ACCESS_GRANT_INVALID',
      '免费课程不能创建课程访问资格'
    );
  }
  return targetCourse;
}

async function getActiveUserOrThrow(query: any, userId: string) {
  const [targetUser] = await query
    .select({ id: user.id })
    .from(user)
    .where(and(eq(user.id, userId), eq(user.isActive, true)))
    .limit(1)
    .for('update');
  if (!targetUser) throw grantError('NOT_FOUND', '用户不存在或已禁用');
  return targetUser;
}

function normalizeDate(value: Date | string | number) {
  const date =
    value instanceof Date ? new Date(value.getTime()) : new Date(value);
  if (Number.isNaN(date.getTime())) {
    throw grantError('INTERNAL_ERROR', '资格时间数据无效');
  }
  return date;
}

async function latestUnrevokedGrant(
  query: any,
  userId: string,
  courseId: string
) {
  const [latest] = await query
    .select({ expiresAt: courseAccessGrant.expiresAt })
    .from(courseAccessGrant)
    .where(
      and(
        eq(courseAccessGrant.userId, userId),
        eq(courseAccessGrant.courseId, courseId),
        isNull(courseAccessGrant.revokedAt)
      )
    )
    .orderBy(desc(courseAccessGrant.expiresAt), desc(courseAccessGrant.id))
    .limit(1)
    .for('update');
  return latest;
}

export async function createCourseAccessGrantInTransaction(
  tx: any,
  input: {
    courseId: string;
    userId: string;
    days: unknown;
    sourceType: string;
    sourceId?: string | null;
    reason: unknown;
    grantedBy: string;
    auditContext?: GrantAuditContext;
    now: Date;
  }
) {
  const days = assertDays(input.days);
  const reason = assertReason(input.reason);
  const sourceType = assertCourseAccessGrantSourceType(input.sourceType);
  const sourceId = assertCourseAccessGrantSourceId(sourceType, input.sourceId);
  const now = normalizeDate(input.now);

  await getRestrictedCourseOrThrow(tx, input.courseId);
  await getActiveUserOrThrow(tx, input.userId);

  const latest = await latestUnrevokedGrant(tx, input.userId, input.courseId);
  const latestExpiresAt = latest ? normalizeDate(latest.expiresAt) : null;
  const startsAt =
    latestExpiresAt && latestExpiresAt.getTime() > now.getTime()
      ? latestExpiresAt
      : now;
  const expiresAt = new Date(startsAt.getTime() + days * DAY_MS);
  const grantId = getUuid();

  await tx.insert(courseAccessGrant).values({
    id: grantId,
    courseId: input.courseId,
    userId: input.userId,
    sourceType,
    sourceId,
    startsAt,
    expiresAt,
    grantedBy: input.grantedBy,
    reason,
    revokedAt: null,
    revokedBy: null,
    revokeReason: null,
    createdAt: now,
  });

  await tx.insert(auditLog).values({
    id: getUuid(),
    actorId: input.grantedBy,
    action: 'course_access_grant.create',
    resourceType: 'course_access_grant',
    resourceId: grantId,
    beforeJson: null,
    afterJson: JSON.stringify({
      courseId: input.courseId,
      userId: input.userId,
      sourceType,
      sourceId,
      startsAt,
      expiresAt,
      days,
      reason,
    }),
    ip: input.auditContext?.ip || null,
    userAgent: input.auditContext?.userAgent || null,
  });

  const [created] = await tx
    .select()
    .from(courseAccessGrant)
    .where(eq(courseAccessGrant.id, grantId))
    .limit(1);
  if (!created) {
    throw grantError('INTERNAL_ERROR', '课程访问资格创建失败');
  }
  return created;
}

export async function createManualCourseAccessGrant(input: {
  courseId: string;
  userId: string;
  days: unknown;
  reason: unknown;
  grantedBy: string;
  auditContext?: GrantAuditContext;
  now?: Date;
}) {
  const days = assertDays(input.days);
  const reason = assertReason(input.reason);
  const now = normalizeDate(input.now || new Date());

  return db().transaction(async (tx: any) => {
    return createCourseAccessGrantInTransaction(tx, {
      courseId: input.courseId,
      userId: input.userId,
      days,
      sourceType: 'manual',
      sourceId: null,
      reason,
      grantedBy: input.grantedBy,
      auditContext: input.auditContext,
      now,
    });
  });
}

export async function listCourseAccessGrants(input: {
  courseId: string;
  page: number;
  pageSize: number;
}) {
  return db().transaction(async (tx: any) => {
    await getRestrictedCourseOrThrow(tx, input.courseId);
    const [totalResult] = await tx
      .select({ count: count() })
      .from(courseAccessGrant)
      .where(eq(courseAccessGrant.courseId, input.courseId));
    const items = await tx
      .select({
        id: courseAccessGrant.id,
        courseId: courseAccessGrant.courseId,
        userId: courseAccessGrant.userId,
        sourceType: courseAccessGrant.sourceType,
        sourceId: courseAccessGrant.sourceId,
        startsAt: courseAccessGrant.startsAt,
        expiresAt: courseAccessGrant.expiresAt,
        grantedBy: courseAccessGrant.grantedBy,
        reason: courseAccessGrant.reason,
        revokedAt: courseAccessGrant.revokedAt,
        revokedBy: courseAccessGrant.revokedBy,
        revokeReason: courseAccessGrant.revokeReason,
        createdAt: courseAccessGrant.createdAt,
        userName: user.name,
        userEmail: user.email,
      })
      .from(courseAccessGrant)
      .leftJoin(user, eq(courseAccessGrant.userId, user.id))
      .where(eq(courseAccessGrant.courseId, input.courseId))
      .orderBy(desc(courseAccessGrant.createdAt), desc(courseAccessGrant.id))
      .limit(input.pageSize)
      .offset((input.page - 1) * input.pageSize);
    return { items, total: Number(totalResult?.count || 0) };
  });
}

export async function listMyCourseAccessGrants(input: {
  userId: string;
  courseId?: string;
  page: number;
  pageSize: number;
}) {
  return db().transaction(async (tx: any) => {
    const conditions = [eq(courseAccessGrant.userId, input.userId)];
    if (input.courseId) {
      conditions.push(eq(courseAccessGrant.courseId, input.courseId));
    }
    const where = and(...conditions);
    const [totalResult] = await tx
      .select({ count: count() })
      .from(courseAccessGrant)
      .where(where);
    const items = await tx
      .select()
      .from(courseAccessGrant)
      .where(where)
      .orderBy(desc(courseAccessGrant.createdAt), desc(courseAccessGrant.id))
      .limit(input.pageSize)
      .offset((input.page - 1) * input.pageSize);
    return { items, total: Number(totalResult?.count || 0) };
  });
}

export async function revokeCourseAccessGrant(input: {
  grantId: string;
  revokedBy: string;
  reason: unknown;
  auditContext?: GrantAuditContext;
  now?: Date;
}) {
  const reason = assertReason(input.reason);
  const now = normalizeDate(input.now || new Date());

  return db().transaction(async (tx: any) => {
    return revokeCourseAccessGrantInTransaction(tx, {
      grantId: input.grantId,
      revokedBy: input.revokedBy,
      reason,
      auditContext: input.auditContext,
      now,
    });
  });
}

export async function revokeCourseAccessGrantInTransaction(
  tx: any,
  input: {
    grantId: string;
    revokedBy: string;
    reason: unknown;
    auditContext?: GrantAuditContext;
    now: Date;
    expectedSourceType?: string;
    expectedSourceId?: string | null;
  }
) {
  const reason = assertReason(input.reason);
  const now = normalizeDate(input.now);
  const [existing] = await tx
    .select()
    .from(courseAccessGrant)
    .where(eq(courseAccessGrant.id, input.grantId))
    .limit(1)
    .for('update');
  if (!existing) throw grantError('NOT_FOUND', '课程访问资格不存在');
  if (
    input.expectedSourceType !== undefined &&
    (existing.sourceType !== input.expectedSourceType ||
      existing.sourceId !== (input.expectedSourceId ?? null))
  ) {
    throw grantError(
      'ACCESS_GRANT_STATE_CONFLICT',
      '课程访问资格来源与订单不匹配'
    );
  }
  if (existing.revokedAt) {
    throw grantError('ACCESS_GRANT_STATE_CONFLICT', '课程访问资格已经撤销');
  }

  await tx
    .update(courseAccessGrant)
    .set({
      revokedAt: now,
      revokedBy: input.revokedBy,
      revokeReason: reason,
    })
    .where(
      and(
        eq(courseAccessGrant.id, input.grantId),
        isNull(courseAccessGrant.revokedAt)
      )
    );

  await tx.insert(auditLog).values({
    id: getUuid(),
    actorId: input.revokedBy,
    action: 'course_access_grant.revoke',
    resourceType: 'course_access_grant',
    resourceId: input.grantId,
    beforeJson: JSON.stringify({
      revokedAt: existing.revokedAt,
      revokedBy: existing.revokedBy,
      revokeReason: existing.revokeReason,
    }),
    afterJson: JSON.stringify({
      revokedAt: now,
      revokedBy: input.revokedBy,
      revokeReason: reason,
    }),
    ip: input.auditContext?.ip || null,
    userAgent: input.auditContext?.userAgent || null,
  });

  const [revoked] = await tx
    .select()
    .from(courseAccessGrant)
    .where(eq(courseAccessGrant.id, input.grantId))
    .limit(1);
  return revoked;
}
