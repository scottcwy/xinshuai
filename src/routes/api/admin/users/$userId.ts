import { createFileRoute } from '@tanstack/react-router';

import { requirePermission } from '@/core/auth/session';
import { getAdminUser } from '@/modules/users/service';
import { respData, respErr } from '@/lib/resp';

const RETIRED_USER_ROUTE_IDS = new Set(['credits']);

function respondError(error: unknown) {
  const typed = error as { code?: unknown; message?: unknown } | null;
  const code = typeof typed?.code === 'string' ? typed.code : 'INTERNAL_ERROR';
  const message =
    typeof typed?.message === 'string' ? typed.message : '服务器内部错误';
  return respErr(code, message);
}

async function GET({
  request,
  params,
}: {
  request: Request;
  params: { userId: string };
}) {
  try {
    if (RETIRED_USER_ROUTE_IDS.has(params.userId)) {
      return respErr('NOT_FOUND');
    }
    await requirePermission(request, 'users.read');
    return respData(await getAdminUser(params.userId));
  } catch (error) {
    return respondError(error);
  }
}

export const Route = createFileRoute('/api/admin/users/$userId')({
  server: {
    handlers: { GET },
  },
});
