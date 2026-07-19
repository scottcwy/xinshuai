import { createFileRoute } from '@tanstack/react-router';

import { requireActiveSessionUser } from '@/core/auth/session';
import { getCurrentUserPermissions } from '@/modules/rbac/service';
import { respData, respErr } from '@/lib/resp';

function respondError(error: unknown) {
  const typed = error as { code?: unknown; message?: unknown } | null;
  const code = typeof typed?.code === 'string' ? typed.code : 'INTERNAL_ERROR';
  const message =
    typeof typed?.message === 'string' ? typed.message : '服务器内部错误';
  return respErr(code, message);
}

async function GET({ request }: { request: Request }) {
  try {
    const current = await requireActiveSessionUser(request);
    return respData(await getCurrentUserPermissions(current.user.id), {
      headers: { 'Cache-Control': 'no-store' },
    });
  } catch (error) {
    return respondError(error);
  }
}

export const Route = createFileRoute('/api/me/permissions')({
  server: {
    handlers: { GET },
  },
});
