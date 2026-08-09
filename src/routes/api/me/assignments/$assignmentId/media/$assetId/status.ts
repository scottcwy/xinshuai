import { createFileRoute } from '@tanstack/react-router';

import { requireActiveSessionUser } from '@/core/auth/session';
import { assignmentErrorResponse } from '@/modules/assignments/http';
import { getAssignmentMediaStatus } from '@/modules/media/assignment-access';
import { assertLearnerAssignmentMediaScope } from '@/modules/submissions/service';
import { respData } from '@/lib/resp';

async function GET({
  request,
  params,
}: {
  request: Request;
  params: { assignmentId: string; assetId: string };
}) {
  try {
    const current = await requireActiveSessionUser(request);
    await assertLearnerAssignmentMediaScope({
      assignmentId: params.assignmentId,
      userId: current.user.id,
    });
    return respData(
      await getAssignmentMediaStatus({
        assignmentId: params.assignmentId,
        userId: current.user.id,
        assetId: params.assetId,
        mode: 'learner',
      })
    );
  } catch (error) {
    return assignmentErrorResponse(error);
  }
}

export const Route = createFileRoute(
  '/api/me/assignments/$assignmentId/media/$assetId/status'
)({
  server: { handlers: { GET } },
});
