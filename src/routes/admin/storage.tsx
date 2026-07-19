import { createFileRoute } from '@tanstack/react-router';

import { AdminContractRoutePage } from './-contract-page';

function StoragePage() {
  return (
    <AdminContractRoutePage
      title="存储容量"
      description="展示公开资源、私有业务资源、备份 Bucket 和合计容量阈值。"
      endpoint="Dashboard API 尚未定义"
      fields="public, private_business, backup, total, 80% threshold, 90% threshold, 20 GB backup reserve"
      errorCodes="待后端定义；沿用 401/403 通用 HTTP 契约"
      workflow={['容量视图', '阈值状态', '备份预留']}
    />
  );
}

export const Route = createFileRoute('/admin/storage')({
  component: StoragePage,
});
