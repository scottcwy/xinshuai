import { createFileRoute } from '@tanstack/react-router';

import { AdminContractRoutePage } from './-contract-page';

function MediaPage() {
  return (
    <AdminContractRoutePage
      title="媒体资产"
      description="查看媒体资产、处理状态、时长、大小、引用和软删除状态。"
      endpoint="/api/admin/media-assets"
      queryEndpoint="/api/admin/media-assets"
      fields="分页 items, total, kind, bucket_class, status, error_code, size_bytes"
      errorCodes="400 VALIDATION_ERROR / 401 UNAUTHORIZED / 403 FORBIDDEN / 409 CONFLICT"
    />
  );
}

export const Route = createFileRoute('/admin/media')({ component: MediaPage });
