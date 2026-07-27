import { createFileRoute } from '@tanstack/react-router';

import { AdminContractRoutePage } from './-contract-page';

function LearnerProgressPage() {
  return (
    <AdminContractRoutePage
      title="学员进度"
      description="按已绑定课程查看学习进度、历史提交和反馈。"
      endpoint=""
      fields="课程、学员、学习进度、观看进度、历史提交"
      errorCodes=""
      workflow={['课程筛选', '学习进度', '历史提交与反馈']}
    />
  );
}

export const Route = createFileRoute('/admin/learner-progress')({
  component: LearnerProgressPage,
});
