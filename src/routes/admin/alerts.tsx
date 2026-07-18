import { createFileRoute } from '@tanstack/react-router';

import { AdminContractRoutePage } from './-contract-page';

function AlertsPage() {
  return (
    <AdminContractRoutePage
      title="系统告警"
      description="查看备份失败、Worker 心跳、媒体失败和容量告警的未解决状态。"
      endpoint="/api/admin/alerts"
      queryEndpoint="/api/admin/alerts"
      fields="分页 items, total, type, severity, status, message, detected_at"
      errorCodes="401 UNAUTHORIZED / 403 FORBIDDEN / 409 CONFLICT"
    />
  );
}

export const Route = createFileRoute('/admin/alerts')({
  component: AlertsPage,
});
