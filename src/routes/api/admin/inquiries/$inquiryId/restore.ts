import { createFileRoute } from '@tanstack/react-router';

import { requirePermission } from '@/core/auth/session';
import { envConfigs } from '@/config';
import { requestAuditContext } from '@/modules/audit/service';
import { restoreInquiry } from '@/modules/inquiries/service';
import { publicContentErrorResponse } from '@/modules/public-content/http';
import { requireSafeMutationOrigin } from '@/lib/request-security';
import { respData } from '@/lib/resp';

async function POST({
  request,
  params,
}: {
  request: Request;
  params: { inquiryId: string };
}) {
  try {
    const current = await requirePermission(request, 'inquiries.write');
    requireSafeMutationOrigin(request, envConfigs.app_url);
    return respData(
      await restoreInquiry({
        inquiryId: params.inquiryId,
        actorId: current.user.id,
        auditContext: requestAuditContext(request),
      })
    );
  } catch (error) {
    return publicContentErrorResponse(error);
  }
}

export const Route = createFileRoute('/api/admin/inquiries/$inquiryId/restore')(
  {
    server: { handlers: { POST } },
  }
);
