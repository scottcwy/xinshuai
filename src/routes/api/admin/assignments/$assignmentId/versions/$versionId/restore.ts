import { createFileRoute } from '@tanstack/react-router';

import {
  requireActiveSessionUser,
  requireCoursePermission,
} from '@/core/auth/session';
import { envConfigs } from '@/config';
import {
  assignmentAuditContext,
  assignmentErrorResponse,
} from '@/modules/assignments/http';
import {
  getAssignmentCourseId,
  restoreAssignmentVersion,
} from '@/modules/assignments/service';
import { requireSafeMutationOrigin } from '@/lib/request-security';
import { respData } from '@/lib/resp';

async function POST({
  request,
  params,
}: {
  request: Request;
  params: { assignmentId: string; versionId: string };
}) {
  try {
    await requireActiveSessionUser(request);
    const courseId = await getAssignmentCourseId(params.assignmentId);
    const current = await requireCoursePermission(
      request,
      courseId,
      'assignments.write'
    );
    requireSafeMutationOrigin(request, envConfigs.app_url);
    return respData(
      await restoreAssignmentVersion({
        assignmentId: params.assignmentId,
        versionId: params.versionId,
        actorId: current.user.id,
        auditContext: assignmentAuditContext(request),
      })
    );
  } catch (error) {
    return assignmentErrorResponse(error);
  }
}

export const Route = createFileRoute(
  '/api/admin/assignments/$assignmentId/versions/$versionId/restore'
)({
  server: {
    handlers: { POST },
  },
});
