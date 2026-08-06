import { createFileRoute } from '@tanstack/react-router';

import { requirePermission } from '@/core/auth/session';
import { envConfigs } from '@/config';
import { requestAuditContext } from '@/modules/audit/service';
import {
  assertAdminVideoStorageConfiguration,
  authorizeAdminVideoUpload,
} from '@/modules/media/admin-video-upload';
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
    const idempotencyKey =
      request.headers.get('Idempotency-Key')?.trim() ||
      (isRecord(body) && typeof body.idempotencyKey === 'string'
        ? body.idempotencyKey.trim()
        : '');
    if (!idempotencyKey) return respErr('IDEMPOTENCY_CONFLICT');
    if (
      !isRecord(body) ||
      typeof body.filename !== 'string' ||
      typeof body.mimeType !== 'string' ||
      typeof body.sizeBytes !== 'number' ||
      !Number.isSafeInteger(body.sizeBytes) ||
      body.sizeBytes <= 0 ||
      typeof body.title !== 'string' ||
      (body.idempotencyKey !== undefined &&
        typeof body.idempotencyKey !== 'string')
    ) {
      return respErr('VALIDATION_ERROR', '视频上传授权参数无效');
    }

    assertAdminVideoStorageConfiguration();
    return respData(
      await authorizeAdminVideoUpload({
        actorId: current.user.id,
        filename: body.filename,
        mimeType: body.mimeType,
        sizeBytes: body.sizeBytes,
        title: body.title,
        idempotencyKey,
        auditContext: requestAuditContext(request),
      })
    );
  } catch (error) {
    return mediaManagementErrorResponse(error);
  }
}

export const Route = createFileRoute('/api/admin/media-assets/video/authorize')(
  {
    server: { handlers: { POST } },
  }
);
