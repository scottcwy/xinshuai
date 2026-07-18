import { createFileRoute } from '@tanstack/react-router';

import { verifyCurrentPassword } from '@/core/auth/security';
import { requirePermission } from '@/core/auth/session';
import { envConfigs } from '@/config';
import {
  siteContentAuditContext,
  siteContentErrorResponse,
} from '@/modules/site-content/http';
import { rollbackSiteContent } from '@/modules/site-content/service';
import { requireSafeMutationOrigin } from '@/lib/request-security';
import { respData, respErr } from '@/lib/resp';

async function POST({
  request,
  params,
}: {
  request: Request;
  params: { key: string };
}) {
  try {
    const current = await requirePermission(request, 'site-content.publish');
    requireSafeMutationOrigin(request, envConfigs.app_url);
    const body = await request.json();
    if (!body || typeof body !== 'object') {
      return respErr('VALIDATION_ERROR', '请求参数无效');
    }
    const values = body as Record<string, unknown>;
    if (typeof values.currentPassword !== 'string') {
      return respErr('PASSWORD_REQUIRED', '当前密码不能为空');
    }
    await verifyCurrentPassword(request, values.currentPassword);
    return respData(
      await rollbackSiteContent({
        key: params.key,
        version: values.version,
        sourceVersion: values.sourceVersion,
        actorId: current.user.id,
        auditContext: siteContentAuditContext(request),
      })
    );
  } catch (error) {
    return siteContentErrorResponse(error);
  }
}

export const Route = createFileRoute('/api/admin/site-content/$key/rollback')({
  server: {
    handlers: { POST },
  },
});
