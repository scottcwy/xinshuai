import { createFileRoute } from '@tanstack/react-router';
import { ArrowLeft } from 'lucide-react';

import { Link } from '@/core/i18n/navigation';
import { AssignmentWorkspace } from '@/components/learner/assignment-workspace';

export const Route = createFileRoute('/learn/assignments/$assignmentId')({
  component: LearnerAssignmentPage,
});

function LearnerAssignmentPage() {
  const { assignmentId } = Route.useParams();
  return (
    <main className="mx-auto w-[min(100%-2rem,900px)] py-8 sm:py-12">
      <Link
        href="/learn"
        className="inline-flex min-h-10 items-center gap-2 text-sm text-white/52 hover:text-white"
      >
        <ArrowLeft className="size-4" />
        返回我的课程
      </Link>
      <header className="mt-5 border-b border-white/10 pb-6">
        <p className="text-xs font-semibold text-[#f59e0b]">课程作业</p>
        <h1 className="mt-3 text-3xl font-semibold break-words text-white">
          作业与提交历史
        </h1>
        <p className="mt-3 text-sm leading-6 text-white/48">
          作业要求会在关联小节中展示。此页用于长内容编辑、附件和历史批改。
        </p>
      </header>
      <div className="py-7">
        <AssignmentWorkspace assignmentId={assignmentId} />
      </div>
    </main>
  );
}
