import { createFileRoute } from '@tanstack/react-router';

import { AdminContractRoutePage } from './-contract-page';

function CoursesPage() {
  return (
    <AdminContractRoutePage
      title="课程管理"
      description="维护课程草稿、访问策略、章节、小节、作业和教师绑定。"
      endpoint="/api/admin/courses"
      queryEndpoint="/api/admin/courses"
      fields="分页 items, total, title, access_policy, access_days, is_published"
      errorCodes="400 VALIDATION_ERROR / 401 UNAUTHORIZED / 403 FORBIDDEN / 409 CONFLICT"
    />
  );
}

export const Route = createFileRoute('/admin/courses')({
  component: CoursesPage,
});
