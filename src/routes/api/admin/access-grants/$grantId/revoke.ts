import { createFileRoute } from '@tanstack/react-router';

import { verifyCurrentPassword } from '@/core/auth/security';
import { requireAdminPermission } from '@/core/auth/session';
import { envConfigs } from '@/config';
import { courseAccessErrorResponse } from '@/modules/course-access/http';
import { revokeCourseAccessGrant } from '@/modules/course-access/lifecycle-service';
import { requireSafeMutationOrigin } from '@/lib/request-security';
import { respData, respErr } from '@/lib/resp';

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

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
  params: { grantId: string };
}) {
  try {
    const current = await requireAdminPermission(
      request,
      'course-access.write'
    );
    requireSafeMutationOrigin(request, envConfigs.app_url);
    const body = await request.json().catch(() => null);
    if (
      !isRecord(body) ||
      typeof body.reason !== 'string' ||
      !body.reason.trim() ||
      typeof body.currentPassword !== 'string'
    ) {
      return respErr(
        'COURSE_ACCESS_GRANT_INVALID',
        'reason 和 currentPassword 参数无效'
      );
    }
    await verifyCurrentPassword(request, body.currentPassword);

    return respData(
      await revokeCourseAccessGrant({
        grantId: params.grantId,
        revokedBy: current.user.id,
        reason: body.reason,
        auditContext: auditContext(request),
      })
    );
  } catch (error) {
    return courseAccessErrorResponse(error);
  }
}

export const Route = createFileRoute(
  '/api/admin/access-grants/$grantId/revoke'
)({
  server: {
    handlers: { POST },
  },
});
