import { createFileRoute } from '@tanstack/react-router';

import { requirePermission } from '@/core/auth/session';
import { envConfigs } from '@/config';
import { requestAuditContext } from '@/modules/audit/service';
import { publicContentErrorResponse } from '@/modules/public-content/http';
import {
  deleteSocialAccount,
  getAdminSocialAccount,
  updateSocialAccount,
} from '@/modules/social-accounts/service';
import { requireSafeMutationOrigin } from '@/lib/request-security';
import { respData, respErr } from '@/lib/resp';

async function GET({
  request,
  params,
}: {
  request: Request;
  params: { accountId: string };
}) {
  try {
    await requirePermission(request, 'site-content.read');
    return respData(await getAdminSocialAccount(params.accountId));
  } catch (error) {
    return publicContentErrorResponse(error);
  }
}

async function PATCH({
  request,
  params,
}: {
  request: Request;
  params: { accountId: string };
}) {
  try {
    const current = await requirePermission(request, 'site-content.write');
    requireSafeMutationOrigin(request, envConfigs.app_url);
    const body = await request.json().catch(() => null);
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      return respErr('SOCIAL_ACCOUNT_INVALID', '社交账号字段无效');
    }
    return respData(
      await updateSocialAccount({
        accountId: params.accountId,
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
  params: { accountId: string };
}) {
  try {
    const current = await requirePermission(request, 'site-content.write');
    requireSafeMutationOrigin(request, envConfigs.app_url);
    return respData(
      await deleteSocialAccount({
        accountId: params.accountId,
        actorId: current.user.id,
        auditContext: requestAuditContext(request),
      })
    );
  } catch (error) {
    return publicContentErrorResponse(error);
  }
}

export const Route = createFileRoute('/api/admin/social-accounts/$accountId')({
  server: { handlers: { GET, PATCH, DELETE } },
});
