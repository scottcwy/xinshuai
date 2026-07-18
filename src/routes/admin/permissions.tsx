import { createFileRoute } from '@tanstack/react-router';

import { AdminContractRoutePage } from './-contract-page';

function PermissionsPage() {
  return (
    <AdminContractRoutePage
      title="权限码"
      description="只读展示代码和迁移注册的权限码；Dashboard 不提供权限码创建、修改或删除。"
      endpoint="/api/admin/permissions"
      queryEndpoint="/api/admin/permissions"
      fields="分页 items, total, code, resource, action, title"
      errorCodes="401 UNAUTHORIZED / 403 FORBIDDEN"
    />
  );
}

export const Route = createFileRoute('/admin/permissions')({
  component: PermissionsPage,
});
