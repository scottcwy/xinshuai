import { createFileRoute } from '@tanstack/react-router';

import { AdminContractRoutePage } from './-contract-page';

function BrandPage() {
  return (
    <AdminContractRoutePage
      title="品牌信息"
      description="维护结构化品牌信息、Logo、排序和显隐。"
      endpoint="/api/admin/{resource}"
      fields="name, logo_asset_id, sort_order, is_active, deleted_at"
      errorCodes="401 UNAUTHORIZED / 403 FORBIDDEN / 409 VERSION_CONFLICT"
    />
  );
}

export const Route = createFileRoute('/admin/brand')({ component: BrandPage });
