import { createFileRoute } from '@tanstack/react-router';

import {
  issuePublicPortfolioPlaybackToken,
  playbackErrorResponse,
} from '@/modules/media/playback-service';
import { requestAuditContext } from '@/modules/audit/service';
import { enforceDbRateLimit } from '@/lib/rate-limit-db';

import { respData, respErr } from '@/lib/resp';

async function POST({
  request,
  params,
}: {
  request: Request;
  params: { caseId: string };
}) {
  try {
    const ip = requestAuditContext(request).ip || 'unknown';
    if (
      !(await enforceDbRateLimit({
        key: `playback-token:${ip}`,
        windowMs: 60 * 60 * 1000,
        limit: 60,
      }))
    ) {
      return respErr('RATE_LIMITED', '操作过于频繁，请稍后重试');
    }
    return respData(await issuePublicPortfolioPlaybackToken(params.caseId));
  } catch (error) {
    const response = playbackErrorResponse(error);
    return respErr(response.code, response.message);
  }
}

export const Route = createFileRoute('/api/public/portfolio/$caseId/playback-token')({
  server: { handlers: { POST } },
});
