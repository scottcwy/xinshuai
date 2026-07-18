import { createFileRoute } from '@tanstack/react-router';

import { AdminContractRoutePage } from './-contract-page';

function CasesPage() {
  return (
    <AdminContractRoutePage
      title="案例管理"
      description="维护官网结构化案例、排序、显隐和关联媒体。"
      endpoint="/api/admin/{resource}"
      fields="案例结构化字段, video_asset_id, sort_index, deleted_at"
      errorCodes="401 UNAUTHORIZED / 403 FORBIDDEN / 409 VERSION_CONFLICT"
    />
  );
}

export const Route = createFileRoute('/admin/cases')({ component: CasesPage });
