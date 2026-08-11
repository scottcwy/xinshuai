import { createFileRoute } from '@tanstack/react-router';

import { requireActiveSessionUser } from '@/core/auth/session';
import { envConfigs } from '@/config';
import { assignmentErrorResponse } from '@/modules/assignments/http';
import { deleteAssignmentMediaAsset } from '@/modules/media/assignment-upload';
import { assertLearnerAssignmentMediaScope } from '@/modules/submissions/service';
import { requireSafeMutationOrigin } from '@/lib/request-security';
import { respData } from '@/lib/resp';

async function DELETE({
  request,
  params,
}: {
  request: Request;
  params: { assignmentId: string; assetId: string };
}) {
  try {
    const current = await requireActiveSessionUser(request);
    requireSafeMutationOrigin(request, envConfigs.app_url);
    await assertLearnerAssignmentMediaScope({
      assignmentId: params.assignmentId,
      userId: current.user.id,
    });
    return respData(
      await deleteAssignmentMediaAsset({
        actorId: current.user.id,
        assignmentId: params.assignmentId,
        assetId: params.assetId,
      })
    );
  } catch (error) {
    return assignmentErrorResponse(error);
  }
}

export const Route = createFileRoute(
  '/api/me/assignments/$assignmentId/media/$assetId'
)({
  server: { handlers: { DELETE } },
});
