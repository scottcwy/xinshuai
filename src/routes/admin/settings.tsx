import { createFileRoute } from '@tanstack/react-router';

import { AdminContractRoutePage } from './-contract-page';

function AdminSettingsPage() {
  return (
    <AdminContractRoutePage
      title="服务配置"
      description="保留结构化设置入口；敏感值必须由后端脱敏返回，不能通过任意键值编辑绕过 Schema。"
      endpoint="Dashboard API 尚未在 docs/backend/API.md 定义"
      fields="固定服务配置 Schema、脱敏敏感值、写入审计"
      errorCodes="待后端定义；沿用 401/403/409 通用 HTTP 契约"
      workflow={['脱敏读取', '固定 Schema 写入', '审计记录']}
    />
  );
}

export const Route = createFileRoute('/admin/settings')({
  component: AdminSettingsPage,
});
