import { createFileRoute } from '@tanstack/react-router';

import {
  issuePublicPortfolioPlaybackToken,
  playbackErrorResponse,
} from '@/modules/media/playback-service';
import { respData, respErr } from '@/lib/resp';

async function POST({
  params,
}: {
  request: Request;
  params: { caseId: string };
}) {
  try {
    return respData(await issuePublicPortfolioPlaybackToken(params.caseId));
  } catch (error) {
    const response = playbackErrorResponse(error);
    return respErr(response.code, response.message);
  }
}

export const Route = createFileRoute('/api/public/portfolio/$caseId/playback-token')({
  server: { handlers: { POST } },
});
