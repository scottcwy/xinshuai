import { createFileRoute } from '@tanstack/react-router';

import { requireCoursePermission } from '@/core/auth/session';
import { assignmentErrorResponse } from '@/modules/assignments/http';
import { issueAdminAssignmentMediaAccess } from '@/modules/media/assignment-access';
import { respData } from '@/lib/resp';

async function POST({
  request,
  params,
}: {
  request: Request;
  params: { courseId: string; assignmentId: string; assetId: string };
}) {
  try {
    const current = await requireCoursePermission(
      request,
      params.courseId,
      'assignments.read'
    );
    const body = await request.json().catch(() => null);
    const disposition =
      body && typeof body === 'object' && body.disposition === 'download'
        ? 'download'
        : 'inline';
    return respData(
      await issueAdminAssignmentMediaAccess({
        courseId: params.courseId,
        assignmentId: params.assignmentId,
        userId: current.user.id,
        assetId: params.assetId,
        disposition,
      })
    );
  } catch (error) {
    return assignmentErrorResponse(error);
  }
}

export const Route = createFileRoute(
  '/api/admin/courses/$courseId/assignments/$assignmentId/media/$assetId/access'
)({
  server: { handlers: { POST } },
});
