import { createFileRoute } from '@tanstack/react-router';

import { verifyCurrentPassword } from '@/core/auth/security';
import { requireAdminPermission } from '@/core/auth/session';
import { envConfigs } from '@/config';
import { courseOrderErrorResponse } from '@/modules/course-orders/http';
import {
  auditContext,
  confirmCourseOrder,
} from '@/modules/course-orders/service';
import { requireSafeMutationOrigin } from '@/lib/request-security';
import { respData, respErr } from '@/lib/resp';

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
      !body ||
      typeof body !== 'object' ||
      typeof body.currentPassword !== 'string'
    ) {
      return respErr('COURSE_ORDER_INVALID', 'currentPassword 参数无效');
    }
    await verifyCurrentPassword(request, body.currentPassword);
    return respData(
      await confirmCourseOrder({
        orderId: params.orderId,
        confirmedBy: current.user.id,
        auditContext: auditContext(request),
      })
    );
  } catch (error) {
    return courseOrderErrorResponse(error);
  }
}

export const Route = createFileRoute(
  '/api/admin/course-orders/$orderId/confirm'
)({
  server: {
    handlers: { POST },
  },
});
