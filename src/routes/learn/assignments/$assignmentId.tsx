import { useQuery } from '@tanstack/react-query';
import { createFileRoute } from '@tanstack/react-router';
import { ArrowLeft } from 'lucide-react';
import { z } from 'zod';

import { Link } from '@/core/i18n/navigation';
import { apiGet } from '@/lib/api-client';
import type { LearnerAssignmentSummary } from '@/lib/learner-academy';
import { useLearnerPreviewPermission } from '@/hooks/use-learner-preview';
import { AssignmentWorkspace } from '@/components/learner/assignment-workspace';
import {
  LearnerLoading,
  LearnerQueryError,
} from '@/components/learner/query-state';

export const Route = createFileRoute('/learn/assignments/$assignmentId')({
  validateSearch: z.object({
    courseVersionId: z.string().trim().min(1).optional(),
    lessonId: z.string().trim().min(1).optional(),
  }),
  component: LearnerAssignmentPage,
});

function LearnerAssignmentPage() {
  const { assignmentId } = Route.useParams();
  const {
    courseVersionId: requestedCourseVersionId,
    lessonId: requestedLessonId,
  } = Route.useSearch();
  const { preview } = useLearnerPreviewPermission();
  const assignmentQuery = useQuery({
    queryKey: [
      'learner-assignment',
      assignmentId,
      requestedCourseVersionId ?? 'current',
      requestedLessonId ?? 'canonical',
    ],
    queryFn: () => {
      const search = new URLSearchParams();
      if (requestedCourseVersionId) {
        search.set('courseVersionId', requestedCourseVersionId);
      }
      if (requestedLessonId) search.set('lessonId', requestedLessonId);
      const query = search.toString();
      return apiGet<LearnerAssignmentSummary>(
        `/api/me/assignments/${assignmentId}${query ? `?${query}` : ''}`
      );
    },
    refetchOnMount: 'always',
    retry: false,
  });

  if (assignmentQuery.isPending || assignmentQuery.isFetching) {
    return (
      <main className="mx-auto w-[min(100%-2rem,900px)] py-8 sm:py-12">
        <LearnerLoading label="正在加载作业" />
      </main>
    );
  }
  if (assignmentQuery.isError) {
    return (
      <main className="mx-auto w-[min(100%-2rem,900px)] py-8 sm:py-12">
        <LearnerQueryError
          error={assignmentQuery.error}
          onRetry={() => assignmentQuery.refetch()}
        />
      </main>
    );
  }

  return (
    <main className="mx-auto w-[min(100%-2rem,900px)] py-8 sm:py-12">
      <Link
        href={`/learn/courses/${assignmentQuery.data.courseId}?courseVersionId=${encodeURIComponent(assignmentQuery.data.courseVersionId)}`}
        className="inline-flex min-h-10 items-center gap-2 text-sm text-[var(--learner-muted)] hover:text-[var(--learner-ink)]"
      >
        <ArrowLeft className="size-4" />
        返回课程
      </Link>
      <header className="mt-5 border-b border-[var(--learner-border-subtle)] pb-7">
        <p className="text-xs font-semibold text-[var(--learner-accent)]">
          课程作业
        </p>
        <h1 className="mt-3 text-3xl font-semibold break-words text-[var(--learner-ink)]">
          作业与提交历史
        </h1>
        <p className="mt-3 text-sm leading-6 text-[var(--learner-body)]">
          关联小节：{assignmentQuery.data.lessonTitle}
        </p>
      </header>
      <div className="py-7">
        <AssignmentWorkspace
          assignmentId={assignmentId}
          assignment={assignmentQuery.data.assignment}
          courseVersionId={assignmentQuery.data.courseVersionId}
          lessonId={assignmentQuery.data.lessonId}
          historical={assignmentQuery.data.accessState === 'historical'}
          readOnly={preview || !assignmentQuery.data.isCurrentCourseVersion}
          readOnlyMessage={
            !assignmentQuery.data.isCurrentCourseVersion
              ? '该页面来自历史发布版本，仅供查看，不能新建提交。'
              : undefined
          }
        />
      </div>
    </main>
  );
}
