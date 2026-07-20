import { createFileRoute } from '@tanstack/react-router';

import { requirePermission } from '@/core/auth/session';
import { getLatestStorageCapacity } from '@/modules/media/capacity-service';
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
    await requirePermission(request, 'media.read');
    return respData(await getLatestStorageCapacity());
  } catch (error) {
    return respondError(error);
  }
}

export const Route = createFileRoute('/api/admin/storage/capacity')({
  server: { handlers: { GET } },
});
