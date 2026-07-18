import { createFileRoute } from '@tanstack/react-router';

import { AdminContractRoutePage } from './-contract-page';

function InquiriesPage() {
  return (
    <AdminContractRoutePage
      title="商务留言"
      description="查询、筛选、标记已读和软删除官网商务留言。"
      endpoint="/api/admin/inquiries"
      queryEndpoint="/api/admin/inquiries"
      fields="分页 items, total, is_read, read_at, deleted_at"
      errorCodes="401 UNAUTHORIZED / 403 FORBIDDEN / 409 CONFLICT"
    />
  );
}

export const Route = createFileRoute('/admin/inquiries')({
  component: InquiriesPage,
});
