import { createFileRoute } from '@tanstack/react-router';

import { requirePermission } from '@/core/auth/session';
import { envConfigs } from '@/config';
import {
  siteContentAuditContext,
  siteContentErrorResponse,
} from '@/modules/site-content/http';
import { updateSiteContentDraft } from '@/modules/site-content/service';
import { requireSafeMutationOrigin } from '@/lib/request-security';
import { respData, respErr } from '@/lib/resp';

async function PUT({
  request,
  params,
}: {
  request: Request;
  params: { key: string };
}) {
  try {
    const current = await requirePermission(request, 'site-content.write');
    requireSafeMutationOrigin(request, envConfigs.app_url);
    const body = await request.json();
    if (!body || typeof body !== 'object') {
      return respErr('VALIDATION_ERROR', '请求参数无效');
    }
    const values = body as Record<string, unknown>;
    if (!('content' in values)) {
      return respErr('VALIDATION_ERROR', 'content 不能为空');
    }
    return respData(
      await updateSiteContentDraft({
        key: params.key,
        version: values.version,
        content: values.content,
        actorId: current.user.id,
        auditContext: siteContentAuditContext(request),
      })
    );
  } catch (error) {
    return siteContentErrorResponse(error);
  }
}

export const Route = createFileRoute('/api/admin/site-content/$key/draft')({
  server: {
    handlers: { PUT },
  },
});
