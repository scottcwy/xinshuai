import { createFileRoute } from '@tanstack/react-router';

import { requireCoursePermission } from '@/core/auth/session';
import { assignmentErrorResponse } from '@/modules/assignments/http';
import { getAssignmentMediaStatus } from '@/modules/media/assignment-access';
import { respData } from '@/lib/resp';

async function GET({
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
    return respData(
      await getAssignmentMediaStatus({
        assignmentId: params.assignmentId,
        userId: current.user.id,
        assetId: params.assetId,
        mode: 'admin',
        courseId: params.courseId,
      })
    );
  } catch (error) {
    return assignmentErrorResponse(error);
  }
}

export const Route = createFileRoute(
  '/api/admin/courses/$courseId/assignments/$assignmentId/media/$assetId/status'
)({
  server: { handlers: { GET } },
});
