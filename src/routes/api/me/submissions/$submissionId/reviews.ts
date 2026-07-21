import { createFileRoute } from '@tanstack/react-router';

import { requireActiveSessionUser } from '@/core/auth/session';
import { submissionErrorResponse } from '@/modules/submissions/http';
import { listSubmissionReviewsForLearner } from '@/modules/submissions/service';
import { parsePageParams, respPage } from '@/lib/resp';

async function GET({
  request,
  params,
}: {
  request: Request;
  params: { submissionId: string };
}) {
  try {
    const current = await requireActiveSessionUser(request);
    const { page, pageSize } = parsePageParams(
      new URL(request.url).searchParams
    );
    const result = await listSubmissionReviewsForLearner({
      submissionId: params.submissionId,
      userId: current.user.id,
      page,
      pageSize,
    });
    return respPage(result.items, result.total, page, pageSize);
  } catch (error) {
    return submissionErrorResponse(error);
  }
}

export const Route = createFileRoute(
  '/api/me/submissions/$submissionId/reviews'
)({
  server: { handlers: { GET } },
});
