import { createFileRoute } from '@tanstack/react-router';

import { requireAdminPermission } from '@/core/auth/session';
import { envConfigs } from '@/config';
import { alertErrorResponse } from '@/modules/alerts/http';
import { resolveSystemAlert } from '@/modules/alerts/service';
import { requireSafeMutationOrigin } from '@/lib/request-security';
import { respData } from '@/lib/resp';

function auditContext(request: Request) {
  const forwardedFor = request.headers.get('x-forwarded-for');
  return {
    ip:
      request.headers.get('cf-connecting-ip') ||
      forwardedFor?.split(',')[0]?.trim() ||
      null,
    userAgent: request.headers.get('user-agent'),
  };
}

async function POST({
  request,
  params,
}: {
  request: Request;
  params: { alertId: string };
}) {
  try {
    const current = await requireAdminPermission(request, 'alerts.write');
    requireSafeMutationOrigin(request, envConfigs.app_url);
    return respData(
      await resolveSystemAlert({
        alertId: params.alertId,
        resolvedBy: current.user.id,
        auditContext: auditContext(request),
      })
    );
  } catch (error) {
    return alertErrorResponse(error);
  }
}

export const Route = createFileRoute('/api/admin/alerts/$alertId/resolve')({
  server: {
    handlers: { POST },
  },
});
