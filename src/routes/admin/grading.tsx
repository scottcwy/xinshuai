import { createFileRoute } from '@tanstack/react-router';

import { AdminContractRoutePage } from './-contract-page';

function GradingPage() {
  return (
    <AdminContractRoutePage
      title="提交与批改"
      description="按课程、作业和状态查看提交版本，并保留每次批改历史。"
      endpoint="/api/admin/assignments/:assignmentId/submissions"
      fields="submission, submitted_at, attempt_no, review history"
      errorCodes="401 UNAUTHORIZED / 403 FORBIDDEN / 404 NOT_FOUND"
    />
  );
}

export const Route = createFileRoute('/admin/grading')({
  component: GradingPage,
});
