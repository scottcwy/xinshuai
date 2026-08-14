import { createFileRoute } from '@tanstack/react-router';

import { requireCoursePermission } from '@/core/auth/session';
import { envConfigs } from '@/config';
import { assignmentErrorResponse } from '@/modules/assignments/http';
import {
  createAssignmentNonVideoUpload,
  parseAssignmentNonVideoUpload,
} from '@/modules/media/assignment-upload';
import { type MultipartUpload } from '@/modules/media/multipart';
import { logMediaUploadFailure } from '@/modules/media/upload-failure-log';
import { requireSafeMutationOrigin } from '@/lib/request-security';
import { respData } from '@/lib/resp';

async function POST({
  request,
  params,
}: {
  request: Request;
  params: { courseId: string; assignmentId: string };
}) {
  let parsed: MultipartUpload | null = null;
  let actorId: string | null = null;
  try {
    const current = await requireCoursePermission(
      request,
      params.courseId,
      'assignments.write'
    );
    actorId = current.user.id;
    requireSafeMutationOrigin(request, envConfigs.app_url);
    parsed = await parseAssignmentNonVideoUpload(request);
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
    logMediaUploadFailure({
      error,
      endpointScope: 'assignment',
      filename: parsed?.file.filename ?? null,
      sizeBytes: parsed?.file.sizeBytes ?? null,
      actorId,
    });
    return assignmentErrorResponse(error);
  }
}

export const Route = createFileRoute(
  '/api/admin/courses/$courseId/assignments/$assignmentId/media'
)({
  server: { handlers: { POST } },
});
