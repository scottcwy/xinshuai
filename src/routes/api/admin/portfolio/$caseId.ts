import { createFileRoute } from '@tanstack/react-router';

import { requirePermission } from '@/core/auth/session';
import { envConfigs } from '@/config';
import { requestAuditContext } from '@/modules/audit/service';
import {
  deletePortfolio,
  getAdminPortfolio,
  updatePortfolio,
} from '@/modules/portfolio/service';
import { publicContentErrorResponse } from '@/modules/public-content/http';
import { requireSafeMutationOrigin } from '@/lib/request-security';
import { respData, respErr } from '@/lib/resp';

async function GET({
  request,
  params,
}: {
  request: Request;
  params: { caseId: string };
}) {
  try {
    await requirePermission(request, 'site-content.read');
    return respData(await getAdminPortfolio(params.caseId));
  } catch (error) {
    return publicContentErrorResponse(error);
  }
}

async function PATCH({
  request,
  params,
}: {
  request: Request;
  params: { caseId: string };
}) {
  try {
    const current = await requirePermission(request, 'site-content.write');
    requireSafeMutationOrigin(request, envConfigs.app_url);
    const body = await request.json().catch(() => null);
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      return respErr('PORTFOLIO_INVALID', '案例字段无效');
    }
    return respData(
      await updatePortfolio({
        caseId: params.caseId,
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
  params: { caseId: string };
}) {
  try {
    const current = await requirePermission(request, 'site-content.write');
    requireSafeMutationOrigin(request, envConfigs.app_url);
    return respData(
      await deletePortfolio({
        caseId: params.caseId,
        actorId: current.user.id,
        auditContext: requestAuditContext(request),
      })
    );
  } catch (error) {
    return publicContentErrorResponse(error);
  }
}

export const Route = createFileRoute('/api/admin/portfolio/$caseId')({
  server: { handlers: { GET, PATCH, DELETE } },
});
