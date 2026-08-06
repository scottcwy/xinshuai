import { createFileRoute } from '@tanstack/react-router';

import { requireCoursePermission } from '@/core/auth/session';
import { envConfigs } from '@/config';
import { assignmentErrorResponse } from '@/modules/assignments/http';
import { authorizeAssignmentVideoUpload } from '@/modules/media/assignment-upload';
import { requireSafeMutationOrigin } from '@/lib/request-security';
import { respData, respErr } from '@/lib/resp';

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object';
}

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
    const body = await request.json().catch(() => null);
    if (
      !isRecord(body) ||
      typeof body.filename !== 'string' ||
      typeof body.mimeType !== 'string' ||
      typeof body.sizeBytes !== 'number'
    ) {
      return respErr('VALIDATION_ERROR', '视频上传授权参数无效');
    }
    return respData(
      await authorizeAssignmentVideoUpload({
        actorId: current.user.id,
        assignmentId: params.assignmentId,
        expectedCourseId: params.courseId,
        filename: body.filename,
        mimeType: body.mimeType,
        declaredSizeBytes: body.sizeBytes,
        idempotencyKey: request.headers.get('Idempotency-Key') || undefined,
      })
    );
  } catch (error) {
    return assignmentErrorResponse(error);
  }
}

export const Route = createFileRoute(
  '/api/admin/courses/$courseId/assignments/$assignmentId/media/video/authorize'
)({
  server: { handlers: { POST } },
});
