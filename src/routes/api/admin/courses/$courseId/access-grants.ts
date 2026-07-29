import { createFileRoute } from '@tanstack/react-router';

import { requireAdminPermission } from '@/core/auth/session';
import { envConfigs } from '@/config';
import { courseAccessErrorResponse } from '@/modules/course-access/http';
import {
  createManualCourseAccessGrant,
  listCourseAccessGrants,
} from '@/modules/course-access/lifecycle-service';
import { isValidAccessDays } from '@/lib/access-days';
import { requireSafeMutationOrigin } from '@/lib/request-security';
import { parsePageParams, respData, respErr, respPage } from '@/lib/resp';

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

async function GET({
  request,
  params,
}: {
  request: Request;
  params: { courseId: string };
}) {
  try {
    await requireAdminPermission(request, 'course-access.read');
    const { page, pageSize } = parsePageParams(
      new URL(request.url).searchParams
    );
    const result = await listCourseAccessGrants({
      courseId: params.courseId,
      page,
      pageSize,
    });
    return respPage(result.items, result.total, page, pageSize);
  } catch (error) {
    return courseAccessErrorResponse(error);
  }
}

async function POST({
  request,
  params,
}: {
  request: Request;
  params: { courseId: string };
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
      typeof body.userId !== 'string' ||
      !body.userId.trim() ||
      !isValidAccessDays(body.days) ||
      typeof body.reason !== 'string' ||
      !body.reason.trim()
    ) {
      return respErr(
        'COURSE_ACCESS_GRANT_INVALID',
        'userId、days 和 reason 参数无效'
      );
    }

    return respData(
      await createManualCourseAccessGrant({
        courseId: params.courseId,
        userId: body.userId.trim(),
        days: body.days,
        reason: body.reason,
        grantedBy: current.user.id,
        auditContext: auditContext(request),
      }),
      { status: 201 }
    );
  } catch (error) {
    return courseAccessErrorResponse(error);
  }
}

export const Route = createFileRoute(
  '/api/admin/courses/$courseId/access-grants'
)({
  server: {
    handlers: { GET, POST },
  },
});
