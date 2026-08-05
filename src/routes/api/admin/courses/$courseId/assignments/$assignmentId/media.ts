import { createFileRoute } from '@tanstack/react-router';

import { requireCoursePermission } from '@/core/auth/session';
import { envConfigs } from '@/config';
import { assignmentErrorResponse } from '@/modules/assignments/http';
import {
  createAssignmentNonVideoUpload,
  parseAssignmentNonVideoUpload,
} from '@/modules/media/assignment-upload';
import { requireSafeMutationOrigin } from '@/lib/request-security';
import { respData } from '@/lib/resp';

async function POST({
  request,
  params,
}: {
  request: Request;
  params: { courseId: string; assignmentId: string };
}) {
  try {
    const current = await requireCoursePermission(
      request,
      params.courseId,
      'assignments.write'
    );
    requireSafeMutationOrigin(request, envConfigs.app_url);
    const parsed = await parseAssignmentNonVideoUpload(request);
    return respData(
      await createAssignmentNonVideoUpload({
        actorId: current.user.id,
        assignmentId: params.assignmentId,
        expectedCourseId: params.courseId,
        parsed,
      }),
      { status: 201 }
    );
  } catch (error) {
    return assignmentErrorResponse(error);
  }
}

export const Route = createFileRoute(
  '/api/admin/courses/$courseId/assignments/$assignmentId/media'
)({
  server: { handlers: { POST } },
});
