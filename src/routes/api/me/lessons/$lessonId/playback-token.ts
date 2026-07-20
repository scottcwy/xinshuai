import { createFileRoute } from '@tanstack/react-router';

import { requireActiveSessionUser } from '@/core/auth/session';
import { envConfigs } from '@/config';
import {
  issueLearnerPlaybackToken,
  playbackErrorResponse,
} from '@/modules/media/playback-service';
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
