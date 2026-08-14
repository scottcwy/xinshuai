import { createFileRoute } from '@tanstack/react-router';

import { requireActiveSessionUser } from '@/core/auth/session';
import { envConfigs } from '@/config';
import { assignmentErrorResponse } from '@/modules/assignments/http';
import { issueLearnerAssignmentMediaBatch } from '@/modules/media/assignment-access';
import { assertLearnerAssignmentMediaScope } from '@/modules/submissions/service';
import { enforceDbRateLimit } from '@/lib/rate-limit-db';
import { requireSafeMutationOrigin } from '@/lib/request-security';
import { respData, respErr } from '@/lib/resp';

async function POST({
  request,
  params,
}: {
  request: Request;
  params: { assignmentId: string };
}) {
  try {
    const current = await requireActiveSessionUser(request);
    requireSafeMutationOrigin(request, envConfigs.app_url);
    // 独立限流 key，不与 attachment-access 共享计数（spec §2.1-1）。
    if (
      !(await enforceDbRateLimit({
        key: `assignment-media-batch:${current.user.id}`,
        windowMs: 60 * 60 * 1000,
        limit: 300,
      }))
    ) {
      return respErr('RATE_LIMITED', '操作过于频繁，请稍后重试');
    }
    const scope = await assertLearnerAssignmentMediaScope({
      assignmentId: params.assignmentId,
      userId: current.user.id,
    });
    return respData(
      await issueLearnerAssignmentMediaBatch({
        assignmentId: params.assignmentId,
        userId: current.user.id,
        versionId: scope.versionId,
      }),
      // 预签名 URL 不可被中间层缓存（spec §2.1-1）。
      { headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (error) {
    return assignmentErrorResponse(error);
  }
}

export const Route = createFileRoute(
  '/api/me/assignments/$assignmentId/media-access'
)({
  server: { handlers: { POST } },
});
