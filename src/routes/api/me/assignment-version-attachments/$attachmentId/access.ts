import { createFileRoute } from '@tanstack/react-router';

import { requireActiveSessionUser } from '@/core/auth/session';
import { envConfigs } from '@/config';
import { issueLearnerAssignmentAttachmentAccess } from '@/modules/media/download-service';
import { requireSafeMutationOrigin } from '@/lib/request-security';
import { respData, respErr } from '@/lib/resp';

function respondError(error: unknown) {
  const typed = error as { code?: unknown; message?: unknown } | null;
  const code = typeof typed?.code === 'string' ? typed.code : 'INTERNAL_ERROR';
  if (code === 'INTERNAL_ERROR') return respErr(code);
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
    const current = await requireActiveSessionUser(request);
    requireSafeMutationOrigin(request, envConfigs.app_url);
    return respData(
      await issueLearnerAssignmentAttachmentAccess(
        current.user.id,
        params.attachmentId
      )
    );
  } catch (error) {
    return respondError(error);
  }
}

export const Route = createFileRoute(
  '/api/me/assignment-version-attachments/$attachmentId/access'
)({ server: { handlers: { POST } } });
