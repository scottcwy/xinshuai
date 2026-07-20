import { createFileRoute } from '@tanstack/react-router';

import { requirePermission } from '@/core/auth/session';
import { envConfigs } from '@/config';
import { requestAuditContext } from '@/modules/audit/service';
import { retryMediaJob } from '@/modules/media/management-service';
import { requireSafeMutationOrigin } from '@/lib/request-security';
import { respData, respErr } from '@/lib/resp';

function respondError(error: unknown) {
  const typed = error as { code?: unknown; message?: unknown } | null;
  const code = typeof typed?.code === 'string' ? typed.code : 'INTERNAL_ERROR';
  const message =
    typeof typed?.message === 'string' ? typed.message : '服务器内部错误';
  return respErr(code, message);
}

async function POST({
  request,
  params,
}: {
  request: Request;
  params: { jobId: string };
}) {
  try {
    const current = await requirePermission(request, 'media.write');
    requireSafeMutationOrigin(request, envConfigs.app_url);
    const result = await retryMediaJob({
      userId: current.user.id,
      jobId: params.jobId,
      auditContext: requestAuditContext(request),
    });
    return respData(result.job, { status: result.status });
  } catch (error) {
    return respondError(error);
  }
}

export const Route = createFileRoute('/api/admin/media-jobs/$jobId/retry')({
  server: { handlers: { POST } },
});
