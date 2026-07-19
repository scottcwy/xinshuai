import { createFileRoute } from '@tanstack/react-router';

import { AdminContractRoutePage } from './-contract-page';

function LearnerProgressPage() {
  return (
    <AdminContractRoutePage
      title="学员进度"
      description="按已绑定课程查看学习进度、历史提交和反馈。"
      endpoint="Dashboard API 尚未定义"
      fields="课程、学员、lesson_progress、video_progress、历史提交"
      errorCodes="待后端定义；沿用 401/403/404 通用 HTTP 契约"
      workflow={['课程筛选', '学习进度', '历史提交与反馈']}
    />
  );
}

export const Route = createFileRoute('/admin/learner-progress')({
  component: LearnerProgressPage,
});
