import { createFileRoute } from '@tanstack/react-router';

import { requireCoursePermission } from '@/core/auth/session';
import { envConfigs } from '@/config';
import { assignmentErrorResponse } from '@/modules/assignments/http';
import { issueAdminAssignmentAttachmentAccess } from '@/modules/media/download-service';
import { enforceDbRateLimit } from '@/lib/rate-limit-db';
import { requireSafeMutationOrigin } from '@/lib/request-security';
import { respData, respErr } from '@/lib/resp';

async function POST({
  request,
  params,
}: {
  request: Request;
  params: {
    courseId: string;
    assignmentId: string;
    attachmentId: string;
  };
}) {
  try {
    const current = await requireCoursePermission(
      request,
      params.courseId,
      'assignments.read'
    );
    requireSafeMutationOrigin(request, envConfigs.app_url);
    if (
      !(await enforceDbRateLimit({
        key: `attachment-access:${current.user.id}`,
        windowMs: 60 * 60 * 1000,
        limit: Number(envConfigs.assignment_media_access_rate_limit) || 300,
      }))
    ) {
      return respErr('RATE_LIMITED', '操作过于频繁，请稍后重试');
    }
    return respData(
      await issueAdminAssignmentAttachmentAccess({
        courseId: params.courseId,
        assignmentId: params.assignmentId,
        attachmentId: params.attachmentId,
      })
    );
  } catch (error) {
    return assignmentErrorResponse(error);
  }
}

export const Route = createFileRoute(
  '/api/admin/courses/$courseId/assignments/$assignmentId/assignment-version-attachments/$attachmentId/access'
)({
  server: { handlers: { POST } },
});
