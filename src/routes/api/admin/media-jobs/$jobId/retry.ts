import { createFileRoute } from '@tanstack/react-router';

import { requirePermission } from '@/core/auth/session';
import { envConfigs } from '@/config';
import { requestAuditContext } from '@/modules/audit/service';
import { mediaManagementErrorResponse } from '@/modules/media/http';
import { retryMediaJob } from '@/modules/media/management-service';
import { requireSafeMutationOrigin } from '@/lib/request-security';
import { respData } from '@/lib/resp';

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
    return mediaManagementErrorResponse(error);
  }
}

export const Route = createFileRoute('/api/admin/media-jobs/$jobId/retry')({
  server: { handlers: { POST } },
});
