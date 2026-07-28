import { createFileRoute } from '@tanstack/react-router';

import { ROLES } from '@/core/auth/rbac';
import { requirePermission } from '@/core/auth/session';
import { getDashboardOverview } from '@/modules/dashboard/service';
import { getCurrentUserPermissions } from '@/modules/rbac/service';
import { respData, respErr } from '@/lib/resp';

function respondError(error: unknown) {
  const typed = error as { code?: unknown; message?: unknown } | null;
  const code = typeof typed?.code === 'string' ? typed.code : 'INTERNAL_ERROR';
  if (code === 'INTERNAL_ERROR') return respErr(code);
  const message =
    typeof typed?.message === 'string' ? typed.message : '服务器内部错误';
  return respErr(code, message);
}

async function GET({ request }: { request: Request }) {
  try {
    const current = await requirePermission(request, 'admin.access');
    const permissions = await getCurrentUserPermissions(current.user.id);
    return respData(
      await getDashboardOverview({
        userId: current.user.id,
        isAdmin: permissions.managementRoles.includes(ROLES.ADMIN),
        permissionCodes: permissions.permissionCodes,
      }),
      { headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (error) {
    return respondError(error);
  }
}

export const Route = createFileRoute('/api/admin/dashboard/overview')({
  server: { handlers: { GET } },
});
