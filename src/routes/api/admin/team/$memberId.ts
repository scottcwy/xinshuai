import { createFileRoute } from '@tanstack/react-router';

import { requirePermission } from '@/core/auth/session';
import { envConfigs } from '@/config';
import { requestAuditContext } from '@/modules/audit/service';
import { publicContentErrorResponse } from '@/modules/public-content/http';
import { deleteTeam, getAdminTeam, updateTeam } from '@/modules/team/service';
import { requireSafeMutationOrigin } from '@/lib/request-security';
import { respData, respErr } from '@/lib/resp';

async function GET({
  request,
  params,
}: {
  request: Request;
  params: { memberId: string };
}) {
  try {
    await requirePermission(request, 'site-content.read');
    return respData(await getAdminTeam(params.memberId));
  } catch (error) {
    return publicContentErrorResponse(error);
  }
}

async function PATCH({
  request,
  params,
}: {
  request: Request;
  params: { memberId: string };
}) {
  try {
    const current = await requirePermission(request, 'site-content.write');
    requireSafeMutationOrigin(request, envConfigs.app_url);
    const body = await request.json().catch(() => null);
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      return respErr('TEAM_MEMBER_INVALID', '团队成员字段无效');
    }
    return respData(
      await updateTeam({
        memberId: params.memberId,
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
  params: { memberId: string };
}) {
  try {
    const current = await requirePermission(request, 'site-content.write');
    requireSafeMutationOrigin(request, envConfigs.app_url);
    return respData(
      await deleteTeam({
        memberId: params.memberId,
        actorId: current.user.id,
        auditContext: requestAuditContext(request),
      })
    );
  } catch (error) {
    return publicContentErrorResponse(error);
  }
}

export const Route = createFileRoute('/api/admin/team/$memberId')({
  server: { handlers: { GET, PATCH, DELETE } },
});
