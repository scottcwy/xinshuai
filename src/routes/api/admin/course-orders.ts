import { createFileRoute } from '@tanstack/react-router';

import { requireAdminPermission } from '@/core/auth/session';
import { envConfigs } from '@/config';
import { courseOrderErrorResponse } from '@/modules/course-orders/http';
import {
  auditContext,
  createCourseOrder,
  listCourseOrders,
} from '@/modules/course-orders/service';
import { isValidAccessDays } from '@/lib/access-days';
import { requireSafeMutationOrigin } from '@/lib/request-security';
import { parsePageParams, respData, respErr, respPage } from '@/lib/resp';

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

async function GET({ request }: { request: Request }) {
  try {
    await requireAdminPermission(request, 'course-orders.read');
    const url = new URL(request.url);
    const { page, pageSize } = parsePageParams(url.searchParams);
    const result = await listCourseOrders({
      page,
      pageSize,
      status: url.searchParams.get('status'),
      userId: url.searchParams.get('userId'),
      courseId: url.searchParams.get('courseId'),
    });
    return respPage(result.items, result.total, page, pageSize);
  } catch (error) {
    return courseOrderErrorResponse(error);
  }
}

async function POST({ request }: { request: Request }) {
  try {
    const current = await requireAdminPermission(
      request,
      'course-orders.write'
    );
    requireSafeMutationOrigin(request, envConfigs.app_url);
    const body = await request.json().catch(() => null);
    if (
      !isRecord(body) ||
      typeof body.userId !== 'string' ||
      !body.userId.trim() ||
      typeof body.courseId !== 'string' ||
      !body.courseId.trim() ||
      !Number.isInteger(body.amountCents) ||
      (body.amountCents as number) < 0 ||
      typeof body.paymentMethod !== 'string' ||
      !body.paymentMethod.trim() ||
      !isValidAccessDays(body.accessDays) ||
      (body.externalTradeNo !== undefined &&
        body.externalTradeNo !== null &&
        typeof body.externalTradeNo !== 'string')
    ) {
      return respErr('COURSE_ORDER_INVALID', '课程订单参数无效');
    }
    return respData(
      await createCourseOrder({
        userId: body.userId.trim(),
        courseId: body.courseId.trim(),
        amountCents: body.amountCents,
        paymentMethod: body.paymentMethod,
        externalTradeNo: body.externalTradeNo,
        accessDays: body.accessDays,
        createdBy: current.user.id,
        auditContext: auditContext(request),
      }),
      { status: 201 }
    );
  } catch (error) {
    return courseOrderErrorResponse(error);
  }
}

export const Route = createFileRoute('/api/admin/course-orders')({
  server: {
    handlers: { GET, POST },
  },
});
