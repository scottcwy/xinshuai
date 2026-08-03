import { createFileRoute } from '@tanstack/react-router';

import { requireActiveSessionUser } from '@/core/auth/session';
import { assignmentErrorResponse } from '@/modules/assignments/http';
import { issueLearnerAssignmentMediaAccess } from '@/modules/media/assignment-access';
import { assertLearnerAssignmentMediaScope } from '@/modules/submissions/service';
import { respData } from '@/lib/resp';

async function POST({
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
    const body = await request.json().catch(() => null);
    const disposition =
      body && typeof body === 'object' && body.disposition === 'download'
        ? 'download'
        : 'inline';
    return respData(
      await issueLearnerAssignmentMediaAccess({
        assignmentId: params.assignmentId,
        userId: current.user.id,
        assetId: params.assetId,
        disposition,
      })
    );
  } catch (error) {
    return assignmentErrorResponse(error);
  }
}

export const Route = createFileRoute(
  '/api/me/assignments/$assignmentId/media/$assetId/access'
)({
  server: { handlers: { POST } },
});
