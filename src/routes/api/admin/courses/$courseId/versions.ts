import { createFileRoute } from '@tanstack/react-router';

import { requireCoursePermission } from '@/core/auth/session';
import { listCourseVersions } from '@/modules/courses/content-service';
import { courseErrorResponse } from '@/modules/courses/http';
import { respData } from '@/lib/resp';

async function GET({
  request,
  params,
}: {
  request: Request;
  params: { courseId: string };
}) {
  try {
    await requireCoursePermission(request, params.courseId, 'courses.read');
    return respData(await listCourseVersions(params.courseId));
  } catch (error) {
    return courseErrorResponse(error);
  }
}

export const Route = createFileRoute('/api/admin/courses/$courseId/versions')({
  server: { handlers: { GET } },
});
