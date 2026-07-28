import { createFileRoute } from '@tanstack/react-router';

import { requireCoursePermission } from '@/core/auth/session';
import { envConfigs } from '@/config';
import {
  assignmentAuditContext,
  assignmentErrorResponse,
} from '@/modules/assignments/http';
import {
  createAssignment,
  listCourseAssignments,
} from '@/modules/assignments/service';
import { requireSafeMutationOrigin } from '@/lib/request-security';
import { parsePageParams, respData, respErr, respPage } from '@/lib/resp';

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object';
}

async function GET({
  request,
  params,
}: {
  request: Request;
  params: { courseId: string };
}) {
  try {
    await requireCoursePermission(request, params.courseId, 'assignments.read');
    const { page, pageSize } = parsePageParams(
      new URL(request.url).searchParams
    );
    const result = await listCourseAssignments(params.courseId, {
      page,
      pageSize,
    });
    return respPage(result.items, result.total, page, pageSize);
  } catch (error) {
    return assignmentErrorResponse(error);
  }
}

async function POST({
  request,
  params,
}: {
  request: Request;
  params: { courseId: string };
}) {
  try {
    const current = await requireCoursePermission(
      request,
      params.courseId,
      'assignments.write'
    );
    requireSafeMutationOrigin(request, envConfigs.app_url);
    const body = await request.json().catch(() => null);
    if (!isRecord(body)) {
      return respErr('VALIDATION_ERROR', '作业参数无效');
    }
    return respData(
      await createAssignment({
        courseId: params.courseId,
        name: body.name,
        contentDoc: body.contentDoc,
        attachments: body.attachments,
        availableFrom: body.availableFrom,
        dueAt: body.dueAt,
        maxAttempts: body.maxAttempts,
        changeNote:
          typeof body.changeNote === 'string' ? body.changeNote : null,
        createdBy: current.user.id,
        auditContext: assignmentAuditContext(request),
      }),
      { status: 201 }
    );
  } catch (error) {
    return assignmentErrorResponse(error);
  }
}

export const Route = createFileRoute(
  '/api/admin/courses/$courseId/assignments'
)({
  server: {
    handlers: { GET, POST },
  },
});
