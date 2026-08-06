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
  getLessonCourseId,
  listLessonAssignmentIds,
  updateLessonAssignments,
} from '@/modules/assignments/service';
import { requireSafeMutationOrigin } from '@/lib/request-security';
import { respData, respErr } from '@/lib/resp';

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object';
}

async function GET({
  request,
  params,
}: {
  request: Request;
  params: { lessonId: string };
}) {
  try {
    await requireActiveSessionUser(request);
    const courseId = await getLessonCourseId(params.lessonId);
    await requireCoursePermission(request, courseId, 'assignments.read');
    return respData(await listLessonAssignmentIds(params.lessonId));
  } catch (error) {
    return assignmentErrorResponse(error);
  }
}

async function PUT({
  request,
  params,
}: {
  request: Request;
  params: { lessonId: string };
}) {
  try {
    await requireActiveSessionUser(request);
    const courseId = await getLessonCourseId(params.lessonId);
    const current = await requireCoursePermission(
      request,
      courseId,
      'assignments.write'
    );
    requireSafeMutationOrigin(request, envConfigs.app_url);
    const body = await request.json().catch(() => null);
    if (
      !isRecord(body) ||
      !Array.isArray(body.assignmentIds) ||
      typeof body.expectedUpdatedAt !== 'string'
    ) {
      return respErr(
        'VALIDATION_ERROR',
        'assignmentIds 和 expectedUpdatedAt 参数无效'
      );
    }
    return respData(
      await updateLessonAssignments({
        lessonId: params.lessonId,
        assignmentIds: body.assignmentIds,
        expectedUpdatedAt: body.expectedUpdatedAt,
        actorId: current.user.id,
        auditContext: assignmentAuditContext(request),
      })
    );
  } catch (error) {
    return assignmentErrorResponse(error);
  }
}

export const Route = createFileRoute(
  '/api/admin/lessons/$lessonId/assignments'
)({
  server: {
    handlers: { GET, PUT },
  },
});
