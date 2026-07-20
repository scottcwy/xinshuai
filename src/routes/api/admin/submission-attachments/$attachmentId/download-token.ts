import { createFileRoute } from '@tanstack/react-router';

import {
  requireActiveSessionUser,
  requireCoursePermission,
} from '@/core/auth/session';
import { envConfigs } from '@/config';
import {
  getSubmissionAttachmentCourseId,
  issueAdminAttachmentDownloadToken,
} from '@/modules/media/download-service';
import { requireSafeMutationOrigin } from '@/lib/request-security';
import { respData, respErr } from '@/lib/resp';

function respondError(error: unknown) {
  const typed = error as { code?: unknown; message?: unknown } | null;
  const code = typeof typed?.code === 'string' ? typed.code : 'INTERNAL_ERROR';
  const message =
    typeof typed?.message === 'string' ? typed.message : '服务器内部错误';
  return respErr(code, message);
}

async function POST({
  request,
  params,
}: {
  request: Request;
  params: { attachmentId: string };
}) {
  try {
    await requireActiveSessionUser(request);
    requireSafeMutationOrigin(request, envConfigs.app_url);
    const courseId = await getSubmissionAttachmentCourseId(params.attachmentId);
    await requireCoursePermission(request, courseId, 'submissions.read');
    return respData(
      await issueAdminAttachmentDownloadToken(params.attachmentId)
    );
  } catch (error) {
    return respondError(error);
  }
}

export const Route = createFileRoute(
  '/api/admin/submission-attachments/$attachmentId/download-token'
)({
  server: { handlers: { POST } },
});
