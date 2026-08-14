import { createFileRoute } from '@tanstack/react-router';

import { requireActiveSessionUser } from '@/core/auth/session';
import { envConfigs } from '@/config';
import { issueLearnerAssignmentAttachmentAccess } from '@/modules/media/download-service';
import { enforceDbRateLimit } from '@/lib/rate-limit-db';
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
