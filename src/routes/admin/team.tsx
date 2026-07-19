import { createFileRoute } from '@tanstack/react-router';

import { AdminContractRoutePage } from './-contract-page';

function TeamPage() {
  return (
    <AdminContractRoutePage
      title="团队管理"
      description="维护团队成员、排序、显隐和作品关联。"
      endpoint="/api/admin/{resource}"
      fields="团队成员结构化字段, sort_order, is_active, deleted_at"
      errorCodes="401 UNAUTHORIZED / 403 FORBIDDEN / 409（稳定错误码待契约冻结）"
      workflow={['结构化字段', '排序与显隐', '软删除']}
    />
  );
}

export const Route = createFileRoute('/admin/team')({ component: TeamPage });
