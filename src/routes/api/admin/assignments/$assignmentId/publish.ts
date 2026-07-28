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
  publishAssignment,
} from '@/modules/assignments/service';
import { requireSafeMutationOrigin } from '@/lib/request-security';
import { respData } from '@/lib/resp';

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object';
}

async function POST({
  request,
  params,
}: {
  request: Request;
  params: { assignmentId: string };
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
    const body = await request.json().catch(() => null);
    return respData(
      await publishAssignment({
        assignmentId: params.assignmentId,
        expectedCurrentVersionId: isRecord(body)
          ? body.expectedCurrentVersionId
          : undefined,
        actorId: current.user.id,
        auditContext: assignmentAuditContext(request),
      })
    );
  } catch (error) {
    return assignmentErrorResponse(error);
  }
}

export const Route = createFileRoute(
  '/api/admin/assignments/$assignmentId/publish'
)({
  server: {
    handlers: { POST },
  },
});
