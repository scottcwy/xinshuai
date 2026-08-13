import { createFileRoute } from '@tanstack/react-router';

import { requireCoursePermission } from '@/core/auth/session';
import { envConfigs } from '@/config';
import { requestAuditContext } from '@/modules/audit/service';
import { publishCourse } from '@/modules/courses/content-service';
import { courseErrorResponse } from '@/modules/courses/http';
import { requireSafeMutationOrigin } from '@/lib/request-security';
import { respData, respErr } from '@/lib/resp';

async function POST({
  request,
  params,
}: {
  request: Request;
  params: { courseId: string };
}) {
  try {
    const current = await requireCoursePermission(
      request,
      params.courseId,
      'courses.publish'
    );
    requireSafeMutationOrigin(request, envConfigs.app_url);
    const body = await request.json().catch(() => null);
    const expectedDraftVersion = (body as Record<string, unknown> | null)
      ?.expectedDraftVersion;
    if (!Number.isInteger(expectedDraftVersion)) {
      return respErr('VALIDATION_ERROR', 'expectedDraftVersion 必须是整数');
    }
    return respData(
      await publishCourse({
        courseId: params.courseId,
        expectedDraftVersion,
        actorId: current.user.id,
        auditContext: requestAuditContext(request),
        signal: request.signal,
      })
    );
  } catch (error) {
    return courseErrorResponse(error);
  }
}

export const Route = createFileRoute('/api/admin/courses/$courseId/publish')({
  server: {
    handlers: { POST },
  },
});
