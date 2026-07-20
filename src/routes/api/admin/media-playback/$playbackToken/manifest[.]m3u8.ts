import { createFileRoute } from '@tanstack/react-router';

import { requirePermission } from '@/core/auth/session';
import {
  getAdminPlaybackManifest,
  playbackErrorResponse,
} from '@/modules/media/playback-service';
import { respErr } from '@/lib/resp';

async function GET({
  request,
  params,
}: {
  request: Request;
  params: { playbackToken: string };
}) {
  try {
    const current = await requirePermission(request, 'media.read');
    const manifest = await getAdminPlaybackManifest(
      current.user.id,
      params.playbackToken
    );
    return new Response(manifest, {
      status: 200,
      headers: {
        'Content-Type': 'application/vnd.apple.mpegurl',
        'Cache-Control': 'private, no-store',
      },
    });
  } catch (error) {
    const response = playbackErrorResponse(error);
    return respErr(response.code, response.message);
  }
}

export const Route = createFileRoute(
  '/api/admin/media-playback/$playbackToken/manifest.m3u8'
)({
  server: { handlers: { GET } },
});
