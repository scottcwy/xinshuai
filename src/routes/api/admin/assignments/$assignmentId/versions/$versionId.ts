import { createFileRoute } from '@tanstack/react-router';

import {
  requireActiveSessionUser,
  requireCoursePermission,
} from '@/core/auth/session';
import { assignmentErrorResponse } from '@/modules/assignments/http';
import {
  getAssignmentCourseId,
  getAssignmentVersionDetail,
} from '@/modules/assignments/service';
import { respData } from '@/lib/resp';

async function GET({
  request,
  params,
}: {
  request: Request;
  params: { assignmentId: string; versionId: string };
}) {
  try {
    await requireActiveSessionUser(request);
    const courseId = await getAssignmentCourseId(params.assignmentId);
    await requireCoursePermission(request, courseId, 'assignments.read');
    return respData(
      await getAssignmentVersionDetail({
        assignmentId: params.assignmentId,
        versionId: params.versionId,
      })
    );
  } catch (error) {
    return assignmentErrorResponse(error);
  }
}

export const Route = createFileRoute(
  '/api/admin/assignments/$assignmentId/versions/$versionId'
)({
  server: { handlers: { GET } },
});
