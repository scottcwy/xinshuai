import { createFileRoute } from '@tanstack/react-router';

import { AdminContractRoutePage } from './-contract-page';

function CourseAccessPage() {
  return (
    <AdminContractRoutePage
      title="课程资格"
      description="按来源展示课程访问资格流水，支持人工赠送和对应撤销。"
      endpoint="/api/admin/courses/:courseId/access-grants"
      fields="source_type, source_id, starts_at, expires_at, revoked_at, reason"
      errorCodes="400 VALIDATION_ERROR / 401 UNAUTHORIZED / 403 FORBIDDEN / 409 CONFLICT"
    />
  );
}

export const Route = createFileRoute('/admin/course-access')({
  component: CourseAccessPage,
});
