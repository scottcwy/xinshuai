import { createFileRoute } from '@tanstack/react-router';

import { requireAdminPermission } from '@/core/auth/session';
import { collectMediaOperationsDetail } from '@/modules/operations/monitoring-service';
import { respData, respErrorFromUnknown } from '@/lib/resp';

async function GET({ request }: { request: Request }) {
  try {
    // 双重限制：真实 admin 系统角色 + operations.read 权限码。
    await requireAdminPermission(request, 'operations.read');
    return respData(await collectMediaOperationsDetail(), {
      headers: { 'Cache-Control': 'no-store' },
    });
  } catch (error) {
    const response = respErrorFromUnknown(error);
    response.headers.set('Cache-Control', 'no-store');
    return response;
  }
}

export const Route = createFileRoute('/api/admin/operations/media')({
  server: { handlers: { GET } },
});
