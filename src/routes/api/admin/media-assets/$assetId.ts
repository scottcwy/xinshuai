import { createFileRoute } from '@tanstack/react-router';

import { requirePermission } from '@/core/auth/session';
import { envConfigs } from '@/config';
import { requestAuditContext } from '@/modules/audit/service';
import {
  deleteMediaAsset,
  getAdminMediaAsset,
  updateMediaAssetTitle,
} from '@/modules/media/management-service';
import { requireSafeMutationOrigin } from '@/lib/request-security';
import { respData, respErr } from '@/lib/resp';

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
  params: { assetId: string };
}) {
  try {
    const current = await requirePermission(request, 'media.read');
    return respData(await getAdminMediaAsset(current.user.id, params.assetId));
  } catch (error) {
    return respondError(error);
  }
}

async function PATCH({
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
    if (
      !body ||
      typeof body !== 'object' ||
      Array.isArray(body) ||
      Object.keys(body).length !== 1 ||
      !Object.prototype.hasOwnProperty.call(body, 'title')
    ) {
      return respErr('MEDIA_TITLE_INVALID');
    }
    return respData(
      await updateMediaAssetTitle({
        userId: current.user.id,
        assetId: params.assetId,
        title: (body as { title?: unknown }).title,
        auditContext: requestAuditContext(request),
      })
    );
  } catch (error) {
    return respondError(error);
  }
}

async function DELETE({
  request,
  params,
}: {
  request: Request;
  params: { assetId: string };
}) {
  try {
    const current = await requirePermission(request, 'media.write');
    requireSafeMutationOrigin(request, envConfigs.app_url);
    return respData(
      await deleteMediaAsset({
        userId: current.user.id,
        assetId: params.assetId,
        auditContext: requestAuditContext(request),
      })
    );
  } catch (error) {
    return respondError(error);
  }
}

export const Route = createFileRoute('/api/admin/media-assets/$assetId')({
  server: { handlers: { GET, PATCH, DELETE } },
});
