import { createFileRoute } from '@tanstack/react-router';

import { AdminContractRoutePage } from './-contract-page';

function MediaTasksPage() {
  return (
    <AdminContractRoutePage
      title="媒体任务"
      description="查看任务租约、尝试次数、脱敏错误和人工重试状态。"
      endpoint="/api/admin/media-jobs/:jobId"
      fields="asset_id, kind, status, attempts, lease_expires_at, error_code, error_message"
      errorCodes="401 UNAUTHORIZED / 403 FORBIDDEN / 404 NOT_FOUND / 409 CONFLICT"
    />
  );
}

export const Route = createFileRoute('/admin/media-tasks')({
  component: MediaTasksPage,
});
