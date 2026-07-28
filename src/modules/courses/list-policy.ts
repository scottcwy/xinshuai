export type CourseAccessPolicyFilter = 'free' | 'restricted';

export interface AdminCourseListFilters {
  search?: string;
  accessPolicy?: CourseAccessPolicyFilter;
  isPublished?: boolean;
}

type CourseListFilterError = Error & { code: 'VALIDATION_ERROR' };

function filterError(message: string): CourseListFilterError {
  const error = new Error(message) as CourseListFilterError;
  error.code = 'VALIDATION_ERROR';
  return error;
}

export function parseAdminCourseListFilters(
  searchParams: URLSearchParams
): AdminCourseListFilters {
  const search = searchParams.get('search')?.trim() || undefined;
  const rawAccessPolicy = searchParams.get('accessPolicy')?.trim() || undefined;
  const rawIsPublished = searchParams.get('isPublished');

  if (search && search.length > 100) {
    throw filterError('search 不能超过 100 个字符');
  }
  if (
    rawAccessPolicy !== undefined &&
    rawAccessPolicy !== 'free' &&
    rawAccessPolicy !== 'restricted'
  ) {
    throw filterError('accessPolicy 参数无效');
  }
  if (
    rawIsPublished !== null &&
    rawIsPublished !== 'true' &&
    rawIsPublished !== 'false'
  ) {
    throw filterError('isPublished 参数无效');
  }

  return {
    search,
    accessPolicy: rawAccessPolicy,
    isPublished:
      rawIsPublished === null ? undefined : rawIsPublished === 'true',
  };
}
