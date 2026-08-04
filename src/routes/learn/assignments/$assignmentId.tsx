import { useQuery } from '@tanstack/react-query';
import { createFileRoute } from '@tanstack/react-router';
import { ArrowLeft } from 'lucide-react';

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
  component: LearnerAssignmentPage,
});

function LearnerAssignmentPage() {
  const { assignmentId } = Route.useParams();
  const { preview } = useLearnerPreviewPermission();
  const assignmentQuery = useQuery({
    queryKey: ['learner-assignment', assignmentId],
    queryFn: () =>
      apiGet<LearnerAssignmentSummary>(`/api/me/assignments/${assignmentId}`),
    retry: false,
  });

  if (assignmentQuery.isPending) {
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
        href={`/learn/courses/${assignmentQuery.data.courseId}`}
        className="inline-flex min-h-10 items-center gap-2 text-sm text-white/52 hover:text-white"
      >
        <ArrowLeft className="size-4" />
        返回课程
      </Link>
      <header className="mt-5 border-b border-white/10 pb-6">
        <p className="text-xs font-semibold text-[#f59e0b]">课程作业</p>
        <h1 className="mt-3 text-3xl font-semibold break-words text-white">
          作业与提交历史
        </h1>
        <p className="mt-3 text-sm leading-6 text-white/48">
          关联小节：{assignmentQuery.data.lessonTitle}
        </p>
      </header>
      <div className="py-7">
        <AssignmentWorkspace
          assignmentId={assignmentId}
          assignment={assignmentQuery.data.assignment}
          historical={assignmentQuery.data.accessState === 'historical'}
          readOnly={preview}
        />
      </div>
    </main>
  );
}
