import { createFileRoute } from '@tanstack/react-router';

import { requirePermission } from '@/core/auth/session';
import { envConfigs } from '@/config';
import { requestAuditContext } from '@/modules/audit/service';
import { mediaManagementErrorResponse } from '@/modules/media/http';
import { cancelMediaAssetProcessing } from '@/modules/media/management-service';
import { requireSafeMutationOrigin } from '@/lib/request-security';
import { respData } from '@/lib/resp';

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

async function POST({
  request,
  params,
}: {
  request: Request;
  params: { assetId: string };
}) {
  try {
    const current = await requirePermission(request, 'media.write');
    requireSafeMutationOrigin(request, envConfigs.app_url);
    const body = await request.json().catch(() => null);
    const reason =
      isRecord(body) && typeof body.reason === 'string'
        ? body.reason
        : undefined;
    return respData(
      await cancelMediaAssetProcessing({
        userId: current.user.id,
        assetId: params.assetId,
        reason,
        auditContext: requestAuditContext(request),
      })
    );
  } catch (error) {
    return mediaManagementErrorResponse(error);
  }
}

export const Route = createFileRoute(
  '/api/admin/media-assets/$assetId/cancel-processing'
)({
  server: { handlers: { POST } },
});
