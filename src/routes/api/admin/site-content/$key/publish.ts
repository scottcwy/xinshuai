import { createFileRoute } from '@tanstack/react-router';

import { requirePermission } from '@/core/auth/session';
import { envConfigs } from '@/config';
import {
  siteContentAuditContext,
  siteContentErrorResponse,
} from '@/modules/site-content/http';
import { publishSiteContent } from '@/modules/site-content/service';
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
    return respData(
      await publishSiteContent({
        key: params.key,
        version: (body as Record<string, unknown>).version,
        actorId: current.user.id,
        auditContext: siteContentAuditContext(request),
      })
    );
  } catch (error) {
    return siteContentErrorResponse(error);
  }
}

export const Route = createFileRoute('/api/admin/site-content/$key/publish')({
  server: {
    handlers: { POST },
  },
});
