import { createFileRoute } from '@tanstack/react-router';

import {
  getPublicPortfolioPlaybackManifest,
  playbackErrorResponse,
} from '@/modules/media/playback-service';
import { respErr } from '@/lib/resp';

async function GET({
  params,
}: {
  request: Request;
  params: { playbackToken: string };
}) {
  try {
    const manifest = await getPublicPortfolioPlaybackManifest(
      params.playbackToken
    );
    return new Response(manifest, {
      status: 200,
      headers: {
        'Content-Type': 'application/vnd.apple.mpegurl',
        'Cache-Control': 'public, max-age=30',
      },
    });
  } catch (error) {
    const response = playbackErrorResponse(error);
    return respErr(response.code, response.message);
  }
}

export const Route = createFileRoute(
  '/api/public/portfolio-playback/$playbackToken/manifest.m3u8'
)({
  server: { handlers: { GET } },
});
