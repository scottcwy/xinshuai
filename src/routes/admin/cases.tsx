import { createFileRoute } from '@tanstack/react-router';

import { AdminContractRoutePage } from './-contract-page';

function CasesPage() {
  return (
    <AdminContractRoutePage
      title="案例管理"
      description="维护官网结构化案例、排序、显隐和关联媒体。"
      endpoint="/api/admin/{resource}"
      fields="案例结构化字段, video_asset_id, sort_index, deleted_at"
      errorCodes="401 UNAUTHORIZED / 403 FORBIDDEN / 409（稳定错误码待契约冻结）"
      workflow={['结构化字段', '排序与显隐', '软删除']}
    />
  );
}

export const Route = createFileRoute('/admin/cases')({ component: CasesPage });
