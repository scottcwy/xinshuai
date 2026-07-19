import { createFileRoute } from '@tanstack/react-router';

import { requirePermission } from '@/core/auth/session';
import { envConfigs } from '@/config';
import { requestAuditContext } from '@/modules/audit/service';
import {
  deleteBrand,
  getAdminBrand,
  updateBrand,
} from '@/modules/brands/service';
import { publicContentErrorResponse } from '@/modules/public-content/http';
import { requireSafeMutationOrigin } from '@/lib/request-security';
import { respData, respErr } from '@/lib/resp';

async function GET({
  request,
  params,
}: {
  request: Request;
  params: { brandId: string };
}) {
  try {
    await requirePermission(request, 'site-content.read');
    return respData(await getAdminBrand(params.brandId));
  } catch (error) {
    return publicContentErrorResponse(error);
  }
}

async function PATCH({
  request,
  params,
}: {
  request: Request;
  params: { brandId: string };
}) {
  try {
    const current = await requirePermission(request, 'site-content.write');
    requireSafeMutationOrigin(request, envConfigs.app_url);
    const body = await request.json().catch(() => null);
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      return respErr('BRAND_INVALID', '品牌字段无效');
    }
    return respData(
      await updateBrand({
        brandId: params.brandId,
        actorId: current.user.id,
        value: body,
        auditContext: requestAuditContext(request),
      })
    );
  } catch (error) {
    return publicContentErrorResponse(error);
  }
}

async function DELETE({
  request,
  params,
}: {
  request: Request;
  params: { brandId: string };
}) {
  try {
    const current = await requirePermission(request, 'site-content.write');
    requireSafeMutationOrigin(request, envConfigs.app_url);
    return respData(
      await deleteBrand({
        brandId: params.brandId,
        actorId: current.user.id,
        auditContext: requestAuditContext(request),
      })
    );
  } catch (error) {
    return publicContentErrorResponse(error);
  }
}

export const Route = createFileRoute('/api/admin/brands/$brandId')({
  server: { handlers: { GET, PATCH, DELETE } },
});
