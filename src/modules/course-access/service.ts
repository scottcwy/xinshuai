import { and, eq, gt, isNull, lte } from 'drizzle-orm';

import { db } from '@/core/db';
import { courseAccessGrant } from '@/config/db/schema';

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
