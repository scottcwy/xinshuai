import { and, asc, eq, gt, isNull, lte } from 'drizzle-orm';

import { db } from '@/core/db';
import { courseAccessGrant } from '@/config/db/schema';
import { countElapsedDays, parseUnlockDay } from '@/lib/course-unlock';

import { isActiveCourseAccessGrant } from './policy';

/**
 * Read-only qualification lookup for learner-facing restricted course flows.
 * Grant creation and lifecycle mutations belong to the later course-order
 * phase and must not be added here.
 */
export async function hasActiveCourseAccess(
  userId: string,
  courseId: string,
  now = new Date(),
  query: any = db()
) {
  const [grant] = await query
    .select({
      startsAt: courseAccessGrant.startsAt,
      expiresAt: courseAccessGrant.expiresAt,
      revokedAt: courseAccessGrant.revokedAt,
    })
    .from(courseAccessGrant)
    .where(
      and(
        eq(courseAccessGrant.userId, userId),
        eq(courseAccessGrant.courseId, courseId),
        isNull(courseAccessGrant.revokedAt),
        lte(courseAccessGrant.startsAt, now),
        gt(courseAccessGrant.expiresAt, now)
      )
    )
    .limit(1);

  return Boolean(grant && isActiveCourseAccessGrant(grant, now));
}

/**
 * 受限课程自然日解锁（方案 C）的只读支撑。
 * 锚点 = 全部授权记录（含已撤销/已过期）中最早 startsAt；进度 = 累计有效自然日。
 * 授权行只更新不删除；此处只读，不做任何写入。
 */
export async function listAllCourseAccessGrants(
  query: any,
  userId: string,
  courseId: string
) {
  return query
    .select({
      startsAt: courseAccessGrant.startsAt,
      expiresAt: courseAccessGrant.expiresAt,
      revokedAt: courseAccessGrant.revokedAt,
    })
    .from(courseAccessGrant)
    .where(
      and(
        eq(courseAccessGrant.userId, userId),
        eq(courseAccessGrant.courseId, courseId)
      )
    )
    .orderBy(asc(courseAccessGrant.startsAt), asc(courseAccessGrant.id));
}

export async function getCourseElapsedDays(
  query: any,
  userId: string,
  courseId: string,
  now = new Date()
) {
  const grants = await listAllCourseAccessGrants(query, userId, courseId);
  return countElapsedDays(grants, now);
}

export function isCourseChapterUnlocked(
  unlockDay: number,
  elapsedDays: number
) {
  return parseUnlockDay(unlockDay) <= elapsedDays;
}
