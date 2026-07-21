import { keepPreviousData, useQuery } from '@tanstack/react-query';

import { apiGet, fetchAllPages, type PageResult } from '@/lib/api-client';
import type { LearnerCourseSummary } from '@/lib/learner-academy';

export function useLearnerCourses(page: number, pageSize = 12) {
  return useQuery({
    queryKey: ['learner-courses', page, pageSize],
    queryFn: () =>
      apiGet<PageResult<LearnerCourseSummary>>(
        `/api/me/courses?page=${page}&pageSize=${pageSize}`
      ),
    placeholderData: keepPreviousData,
    retry: false,
  });
}

export function useAllLearnerCourses() {
  return useQuery({
    queryKey: ['learner-courses', 'all'],
    queryFn: () =>
      fetchAllPages<LearnerCourseSummary>(
        (page, pageSize) =>
          apiGet<PageResult<LearnerCourseSummary>>(
            `/api/me/courses?page=${page}&pageSize=${pageSize}`
          ),
        100
      ),
    staleTime: 30_000,
    retry: false,
  });
}
