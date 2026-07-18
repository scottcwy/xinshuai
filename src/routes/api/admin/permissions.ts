import { createFileRoute } from '@tanstack/react-router';

import type { RegisteredPermission } from '@/core/auth/permissions';
import { requirePermission } from '@/core/auth/session';
import { getPermissions } from '@/modules/rbac/service';
import { parsePageParams, respErr, respPage } from '@/lib/resp';

function respondError(error: unknown) {
  const typed = error as { code?: unknown; message?: unknown } | null;
  const code = typeof typed?.code === 'string' ? typed.code : 'INTERNAL_ERROR';
  const message =
    typeof typed?.message === 'string' ? typed.message : '服务器内部错误';
  return respErr(code, message);
}

async function GET({ request }: { request: Request }) {
  try {
    await requirePermission(request, 'roles.read');

    const { searchParams } = new URL(request.url);
    const { page, pageSize, offset } = parsePageParams(searchParams);
    const search = searchParams.get('search')?.trim().toLowerCase();
    const allPermissions = await getPermissions();
    const filtered = search
      ? allPermissions.filter((item: RegisteredPermission) =>
          [item.code, item.resource, item.action, item.title].some((value) =>
            value.toLowerCase().includes(search)
          )
        )
      : allPermissions;

    return respPage(
      filtered.slice(offset, offset + pageSize),
      filtered.length,
      page,
      pageSize
    );
  } catch (error) {
    return respondError(error);
  }
}

export const Route = createFileRoute('/api/admin/permissions')({
  server: {
    handlers: { GET },
  },
});
