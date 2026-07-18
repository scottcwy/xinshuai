import { createFileRoute } from '@tanstack/react-router';

import { requireAdminPermission } from '@/core/auth/session';
import { envConfigs } from '@/config';
import { courseOrderErrorResponse } from '@/modules/course-orders/http';
import {
  auditContext,
  cancelCourseOrder,
} from '@/modules/course-orders/service';
import { requireSafeMutationOrigin } from '@/lib/request-security';
import { respData } from '@/lib/resp';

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
    return respData(
      await cancelCourseOrder({
        orderId: params.orderId,
        cancelledBy: current.user.id,
        auditContext: auditContext(request),
      })
    );
  } catch (error) {
    return courseOrderErrorResponse(error);
  }
}

export const Route = createFileRoute(
  '/api/admin/course-orders/$orderId/cancel'
)({
  server: {
    handlers: { POST },
  },
});
