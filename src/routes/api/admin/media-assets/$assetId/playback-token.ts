import { createFileRoute } from '@tanstack/react-router';

import { requirePermission } from '@/core/auth/session';
import { envConfigs } from '@/config';
import {
  issueAdminPlaybackToken,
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
  params: { assetId: string };
}) {
  try {
    const current = await requirePermission(request, 'media.read');
    requireSafeMutationOrigin(request, envConfigs.app_url);
    if (
      !(await enforceDbRateLimit({
        key: `playback-token:${current.user.id}`,
        windowMs: 60 * 60 * 1000,
        limit: 60,
      }))
    ) {
      return respErr('RATE_LIMITED', '操作过于频繁，请稍后重试');
    }
    return respData(
      await issueAdminPlaybackToken(current.user.id, params.assetId)
    );
  } catch (error) {
    const response = playbackErrorResponse(error);
    return respErr(response.code, response.message);
  }
}

export const Route = createFileRoute(
  '/api/admin/media-assets/$assetId/playback-token'
)({
  server: { handlers: { POST } },
});
