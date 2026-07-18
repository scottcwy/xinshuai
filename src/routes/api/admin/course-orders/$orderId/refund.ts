import { createFileRoute } from '@tanstack/react-router';

import { verifyCurrentPassword } from '@/core/auth/security';
import { requireAdminPermission } from '@/core/auth/session';
import { envConfigs } from '@/config';
import { courseOrderErrorResponse } from '@/modules/course-orders/http';
import {
  auditContext,
  refundCourseOrder,
} from '@/modules/course-orders/service';
import { requireSafeMutationOrigin } from '@/lib/request-security';
import { respData, respErr } from '@/lib/resp';

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

async function POST({
  request,
  params,
}: {
  request: Request;
  params: { orderId: string };
}) {
  try {
    const current = await requireAdminPermission(
      request,
      'course-orders.write'
    );
    requireSafeMutationOrigin(request, envConfigs.app_url);
    const body = await request.json().catch(() => null);
    if (
      !isRecord(body) ||
      typeof body.currentPassword !== 'string' ||
      (body.reason !== undefined &&
        body.reason !== null &&
        typeof body.reason !== 'string')
    ) {
      return respErr('COURSE_ORDER_INVALID', '退款参数无效');
    }
    await verifyCurrentPassword(request, body.currentPassword);
    return respData(
      await refundCourseOrder({
        orderId: params.orderId,
        refundedBy: current.user.id,
        reason: body.reason,
        auditContext: auditContext(request),
      })
    );
  } catch (error) {
    return courseOrderErrorResponse(error);
  }
}

export const Route = createFileRoute(
  '/api/admin/course-orders/$orderId/refund'
)({
  server: {
    handlers: { POST },
  },
});
