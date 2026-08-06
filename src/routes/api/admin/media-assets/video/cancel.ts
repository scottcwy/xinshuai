import { createFileRoute } from '@tanstack/react-router';

import { requirePermission } from '@/core/auth/session';
import { envConfigs } from '@/config';
import { requestAuditContext } from '@/modules/audit/service';
import { cancelAdminVideoUpload } from '@/modules/media/admin-video-upload';
import { mediaManagementErrorResponse } from '@/modules/media/http';
import { requireSafeMutationOrigin } from '@/lib/request-security';
import { respData, respErr } from '@/lib/resp';

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

async function POST({ request }: { request: Request }) {
  try {
    const current = await requirePermission(request, 'media.write');
    requireSafeMutationOrigin(request, envConfigs.app_url);
    const body = await request.json().catch(() => null);
    if (
      !isRecord(body) ||
      typeof body.sessionId !== 'string' ||
      !body.sessionId.trim() ||
      (body.reason !== undefined && typeof body.reason !== 'string')
    ) {
      return respErr('VALIDATION_ERROR', '视频上传取消参数无效');
    }
    return respData(
      await cancelAdminVideoUpload({
        sessionId: body.sessionId.trim(),
        actorId: current.user.id,
        reason: body.reason,
        auditContext: requestAuditContext(request),
      })
    );
  } catch (error) {
    return mediaManagementErrorResponse(error);
  }
}

export const Route = createFileRoute('/api/admin/media-assets/video/cancel')({
  server: { handlers: { POST } },
});
