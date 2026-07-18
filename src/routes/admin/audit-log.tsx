import { createFileRoute } from '@tanstack/react-router';

import { AdminContractRoutePage } from './-contract-page';

function AuditLogPage() {
  return (
    <AdminContractRoutePage
      title="审计日志"
      description="只读查询管理操作、对象变化、操作者和导出记录。"
      endpoint="/api/admin/audit-logs"
      queryEndpoint="/api/admin/audit-logs"
      fields="分页 items, total, actor_id, action, resource_type, resource_id, created_at"
      errorCodes="401 UNAUTHORIZED / 403 FORBIDDEN"
    />
  );
}

export const Route = createFileRoute('/admin/audit-log')({
  component: AuditLogPage,
});
