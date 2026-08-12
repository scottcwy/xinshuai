import { createFileRoute } from '@tanstack/react-router';

import { requireCoursePermission } from '@/core/auth/session';
import { envConfigs } from '@/config';
import { assignmentErrorResponse } from '@/modules/assignments/http';
import { deleteAssignmentMediaAsset } from '@/modules/media/assignment-upload';
import { requireSafeMutationOrigin } from '@/lib/request-security';
import { respData } from '@/lib/resp';

async function DELETE({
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
      'assignments.write'
    );
    requireSafeMutationOrigin(request, envConfigs.app_url);
    return respData(
      await deleteAssignmentMediaAsset({
        actorId: current.user.id,
        assignmentId: params.assignmentId,
        assetId: params.assetId,
        expectedCourseId: params.courseId,
        allowAdminOverride: true,
      })
    );
  } catch (error) {
    return assignmentErrorResponse(error);
  }
}

export const Route = createFileRoute(
  '/api/admin/courses/$courseId/assignments/$assignmentId/media/$assetId'
)({
  server: { handlers: { DELETE } },
});
