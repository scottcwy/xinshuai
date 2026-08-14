import { createFileRoute } from '@tanstack/react-router';

import { requireActiveSessionUser } from '@/core/auth/session';
import { envConfigs } from '@/config';
import {
  issueLearnerPlaybackToken,
  playbackErrorResponse,
} from '@/modules/media/playback-service';
import { enforceDbRateLimit } from '@/lib/rate-limit-db';
import { requireSafeMutationOrigin } from '@/lib/request-security';
import { respData, respErr } from '@/lib/resp';

async function POST({
  request,
  params,
}: {
  request: Request;
  params: { lessonId: string };
}) {
  try {
    const current = await requireActiveSessionUser(request);
    requireSafeMutationOrigin(request, envConfigs.app_url);
    if (
      !(await enforceDbRateLimit({
        key: `playback-token:${current.user.id}`,
        windowMs: 60 * 60 * 1000,
        limit: 300,
      }))
    ) {
      return respErr('RATE_LIMITED', '操作过于频繁，请稍后重试');
    }
    return respData(
      await issueLearnerPlaybackToken(current.user.id, params.lessonId)
    );
  } catch (error) {
    const response = playbackErrorResponse(error);
    return respErr(response.code, response.message);
  }
}

export const Route = createFileRoute(
  '/api/me/lessons/$lessonId/playback-token'
)({
  server: { handlers: { POST } },
});
