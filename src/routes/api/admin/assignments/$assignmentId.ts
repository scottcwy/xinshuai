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
  getAssignmentDetail,
  softDeleteAssignment,
  updateAssignment,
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
  params: { assignmentId: string };
}) {
  try {
    await requireActiveSessionUser(request);
    const courseId = await getAssignmentCourseId(params.assignmentId);
    await requireCoursePermission(request, courseId, 'assignments.read');
    return respData(await getAssignmentDetail(params.assignmentId));
  } catch (error) {
    return assignmentErrorResponse(error);
  }
}

async function PATCH({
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
    if (!isRecord(body)) {
      return respErr('VALIDATION_ERROR', '作业参数无效');
    }
    return respData(
      await updateAssignment({
        assignmentId: params.assignmentId,
        name: body.name,
        contentDoc: body.contentDoc,
        attachments: body.attachments,
        changeNote:
          typeof body.changeNote === 'string' ? body.changeNote : null,
        expectedCurrentVersionId: body.expectedCurrentVersionId,
        availableFrom: body.availableFrom,
        dueAt: body.dueAt,
        maxAttempts: body.maxAttempts,
        actorId: current.user.id,
        auditContext: assignmentAuditContext(request),
      })
    );
  } catch (error) {
    return assignmentErrorResponse(error);
  }
}

async function DELETE({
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
    return respData(
      await softDeleteAssignment({
        assignmentId: params.assignmentId,
        actorId: current.user.id,
        auditContext: assignmentAuditContext(request),
      })
    );
  } catch (error) {
    return assignmentErrorResponse(error);
  }
}

export const Route = createFileRoute('/api/admin/assignments/$assignmentId')({
  server: {
    handlers: { GET, PATCH, DELETE },
  },
});
