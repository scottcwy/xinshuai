export const COURSE_ACCESS_POLICIES = ['free', 'restricted'] as const;

export function assertCourseEditable(isPublished: boolean) {
  if (isPublished) {
    const error = new Error('已发布课程必须先下架才能修改') as Error & {
      code: string;
    };
    error.code = 'COURSE_PUBLISHED_IMMUTABLE';
    throw error;
  }
}

export type CourseAccessPolicy = (typeof COURSE_ACCESS_POLICIES)[number];

type CoursePolicyError = Error & { code: string };

function coursePolicyError(code: string, message: string): CoursePolicyError {
  const error = new Error(message) as CoursePolicyError;
  error.code = code;
  return error;
}

export function assertCourseAccessPolicy(
  value: string
): asserts value is CourseAccessPolicy {
  if (!COURSE_ACCESS_POLICIES.includes(value as CourseAccessPolicy)) {
    throw coursePolicyError(
      'VALIDATION_ERROR',
      '课程 access_policy 只能是 free/restricted'
    );
  }
}

export function areLinkedMediaAssetsReady(
  linkedAssetIds: readonly (string | null | undefined)[],
  readyAssetIds: readonly string[]
) {
  const linked = new Set(
    linkedAssetIds.filter((assetId): assetId is string => Boolean(assetId))
  );
  if (linked.size === 0) return true;

  const ready = new Set(readyAssetIds);
  return [...linked].every((assetId) => ready.has(assetId));
}

export function assertCoursePublishable(input: {
  title: string;
  excerpt: string;
  accessPolicy: string;
  chapterCount: number;
  lessonCount: number;
  teacherCount: number;
  requiresManualReview: boolean;
  allVideosReady: boolean;
}) {
  assertCourseAccessPolicy(input.accessPolicy);
  if (!input.title.trim() || !input.excerpt.trim()) {
    throw coursePolicyError(
      'COURSE_INCOMPLETE',
      '课程发布前必须填写标题和公开简介'
    );
  }
  if (input.chapterCount < 1 || input.lessonCount < 1) {
    throw coursePolicyError(
      'COURSE_INCOMPLETE',
      '课程至少需要一个章节和一个小节'
    );
  }
  if (!input.allVideosReady) {
    throw coursePolicyError('MEDIA_NOT_READY', '课程关联视频尚未全部 ready');
  }
  if (input.requiresManualReview && input.accessPolicy === 'free') {
    throw coursePolicyError(
      'FREE_COURSE_REVIEW_FORBIDDEN',
      '免费课程不能启用人工批改'
    );
  }
  if (input.requiresManualReview && input.teacherCount < 1) {
    throw coursePolicyError(
      'TEACHER_REQUIRED',
      '需要人工批改的课程至少绑定一名教师'
    );
  }
}
