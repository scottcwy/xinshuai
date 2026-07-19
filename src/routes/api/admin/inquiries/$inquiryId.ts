import { createFileRoute } from '@tanstack/react-router';

import { requirePermission } from '@/core/auth/session';
import { envConfigs } from '@/config';
import { requestAuditContext } from '@/modules/audit/service';
import {
  deleteInquiry,
  getAdminInquiry,
  updateInquiryRead,
} from '@/modules/inquiries/service';
import { publicContentErrorResponse } from '@/modules/public-content/http';
import { requireSafeMutationOrigin } from '@/lib/request-security';
import { respData, respErr } from '@/lib/resp';

async function GET({
  request,
  params,
}: {
  request: Request;
  params: { inquiryId: string };
}) {
  try {
    await requirePermission(request, 'inquiries.read');
    return respData(await getAdminInquiry(params.inquiryId));
  } catch (error) {
    return publicContentErrorResponse(error);
  }
}

async function PATCH({
  request,
  params,
}: {
  request: Request;
  params: { inquiryId: string };
}) {
  try {
    const current = await requirePermission(request, 'inquiries.write');
    requireSafeMutationOrigin(request, envConfigs.app_url);
    const body = await request.json().catch(() => null);
    if (
      !body ||
      typeof body !== 'object' ||
      Array.isArray(body) ||
      typeof body.isRead !== 'boolean' ||
      Object.keys(body).length !== 1
    ) {
      return respErr('INQUIRY_INVALID', '请求体只接受 isRead');
    }
    return respData(
      await updateInquiryRead({
        inquiryId: params.inquiryId,
        isRead: body.isRead,
        actorId: current.user.id,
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
  params: { inquiryId: string };
}) {
  try {
    const current = await requirePermission(request, 'inquiries.write');
    requireSafeMutationOrigin(request, envConfigs.app_url);
    return respData(
      await deleteInquiry({
        inquiryId: params.inquiryId,
        actorId: current.user.id,
        auditContext: requestAuditContext(request),
      })
    );
  } catch (error) {
    return publicContentErrorResponse(error);
  }
}

export const Route = createFileRoute('/api/admin/inquiries/$inquiryId')({
  server: { handlers: { GET, PATCH, DELETE } },
});
