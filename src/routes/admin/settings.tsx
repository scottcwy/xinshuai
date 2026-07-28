import { createFileRoute } from '@tanstack/react-router';

import { AdminContractRoutePage } from './-contract-page';

function AdminSettingsPage() {
  return (
    <AdminContractRoutePage
      title="服务配置"
      description="管理第三方服务连接和敏感配置。"
      endpoint=""
      fields="服务配置、敏感信息保护、操作记录"
      errorCodes=""
      workflow={['安全读取', '更新配置', '操作记录']}
    />
  );
}

export const Route = createFileRoute('/admin/settings')({
  component: AdminSettingsPage,
});
