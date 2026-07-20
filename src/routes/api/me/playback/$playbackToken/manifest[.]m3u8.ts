import { createFileRoute } from '@tanstack/react-router';

import { requireActiveSessionUser } from '@/core/auth/session';
import {
  getLearnerPlaybackManifest,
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
    const current = await requireActiveSessionUser(request);
    const manifest = await getLearnerPlaybackManifest(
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
  '/api/me/playback/$playbackToken/manifest.m3u8'
)({
  server: { handlers: { GET } },
});
