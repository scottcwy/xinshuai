type GrantTime = Date | number | string | null | undefined;

export const COURSE_ACCESS_GRANT_SOURCE_TYPES = [
  'manual',
  'order',
  'compensation',
] as const;

export type CourseAccessGrantSourceType =
  (typeof COURSE_ACCESS_GRANT_SOURCE_TYPES)[number];

type CourseAccessGrantPolicyError = Error & { code: string };

export function assertCourseAccessGrantCourseId(
  value: unknown
): string | undefined {
  if (value === undefined) return undefined;
  if (typeof value !== 'string' || !/^[A-Za-z0-9_-]{1,128}$/.test(value)) {
    const error = new Error(
      'courseId 参数无效'
    ) as CourseAccessGrantPolicyError;
    error.code = 'COURSE_ACCESS_GRANT_INVALID';
    throw error;
  }
  return value;
}

export function assertCourseAccessGrantSourceType(
  value: unknown
): CourseAccessGrantSourceType {
  if (
    typeof value !== 'string' ||
    !COURSE_ACCESS_GRANT_SOURCE_TYPES.includes(
      value as CourseAccessGrantSourceType
    )
  ) {
    const error = new Error(
      '课程访问资格来源类型无效'
    ) as CourseAccessGrantPolicyError;
    error.code = 'COURSE_ACCESS_GRANT_INVALID';
    throw error;
  }
  return value as CourseAccessGrantSourceType;
}

export function assertCourseAccessGrantSourceId(
  sourceType: unknown,
  value: unknown
): string | null {
  const normalizedSourceType = assertCourseAccessGrantSourceType(sourceType);
  if (normalizedSourceType === 'manual') {
    if (value !== null && value !== undefined) {
      const error = new Error(
        '人工课程访问资格不能关联来源 ID'
      ) as CourseAccessGrantPolicyError;
      error.code = 'COURSE_ACCESS_GRANT_INVALID';
      throw error;
    }
    return null;
  }

  if (typeof value !== 'string' || !value.trim()) {
    const error = new Error(
      '订单或补偿课程访问资格必须关联来源 ID'
    ) as CourseAccessGrantPolicyError;
    error.code = 'COURSE_ACCESS_GRANT_INVALID';
    throw error;
  }
  return value.trim();
}

export type CourseAccessGrantLike = {
  startsAt: GrantTime;
  expiresAt: GrantTime;
  revokedAt: GrantTime;
};

function toDate(value: GrantTime) {
  if (value instanceof Date) return value;
  if (typeof value === 'number' || typeof value === 'string') {
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? null : date;
  }
  return null;
}

export function isActiveCourseAccessGrant(
  grant: CourseAccessGrantLike,
  now = new Date()
) {
  if (grant.revokedAt !== null) return false;

  const startsAt = toDate(grant.startsAt);
  const expiresAt = toDate(grant.expiresAt);
  const current = toDate(now);
  if (!startsAt || !expiresAt || !current) return false;

  return (
    startsAt.getTime() <= current.getTime() &&
    current.getTime() < expiresAt.getTime()
  );
}
