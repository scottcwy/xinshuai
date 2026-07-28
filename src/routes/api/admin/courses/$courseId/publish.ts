import { createFileRoute } from '@tanstack/react-router';

import { requireCoursePermission } from '@/core/auth/session';
import { envConfigs } from '@/config';
import { requestAuditContext } from '@/modules/audit/service';
import { publishCourse } from '@/modules/courses/content-service';
import { courseErrorResponse } from '@/modules/courses/http';
import { requireSafeMutationOrigin } from '@/lib/request-security';
import { respData } from '@/lib/resp';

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
    return respData(
      await publishCourse(
        params.courseId,
        current.user.id,
        requestAuditContext(request)
      )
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
