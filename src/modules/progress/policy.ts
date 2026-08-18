export const ADMIN_PROGRESS_STATUSES = [
  'not_started',
  'learning',
  'completed',
  'review_pending',
] as const;

export type AdminProgressStatus = (typeof ADMIN_PROGRESS_STATUSES)[number];

type ProgressPolicyError = Error & { code: string };

function progressError(message: string): ProgressPolicyError {
  const error = new Error(message) as ProgressPolicyError;
  error.code = 'PROGRESS_INVALID';
  return error;
}

export function deriveLearnerProgressStatus(input: {
  pendingAssignments: number;
  hasActivity: boolean;
  requiredLessons: number;
  completedRequiredLessons: number;
}): AdminProgressStatus {
  if (input.pendingAssignments > 0) return 'review_pending';
  if (!input.hasActivity) return 'not_started';
  if (
    input.requiredLessons > 0 &&
    input.completedRequiredLessons >= input.requiredLessons
  ) {
    return 'completed';
  }
  return 'learning';
}

export function parseAdminProgressFilters(searchParams: URLSearchParams): {
  courseId: string;
  search: string;
  status: AdminProgressStatus | null;
} {
  const courseId = (searchParams.get('courseId') || '').trim();
  const search = (searchParams.get('search') || '').trim();
  const rawStatus = (searchParams.get('status') || '').trim();

  if (!courseId || courseId.length > 191) {
    throw progressError('courseId 必填且长度不能超过 191');
  }
  if (search.length > 100) {
    throw progressError('search 长度不能超过 100');
  }
  if (
    rawStatus &&
    !ADMIN_PROGRESS_STATUSES.includes(rawStatus as AdminProgressStatus)
  ) {
    throw progressError('status 参数无效');
  }

  return {
    courseId,
    search,
    status: rawStatus ? (rawStatus as AdminProgressStatus) : null,
  };
}

export function parseAdminLearnerLessonProgressParams(
  searchParams: URLSearchParams
): { courseId: string } {
  const courseId = (searchParams.get('courseId') || '').trim();
  if (!courseId || courseId.length > 191) {
    throw progressError('courseId 必填且长度不能超过 191');
  }
  return { courseId };
}
