import { createFileRoute } from '@tanstack/react-router';

import { requirePermission } from '@/core/auth/session';
import { envConfigs } from '@/config';
import {
  issueAdminPlaybackToken,
  playbackErrorResponse,
} from '@/modules/media/playback-service';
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
