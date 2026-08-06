import { createFileRoute } from '@tanstack/react-router';

import { requireActiveSessionUser } from '@/core/auth/session';
import { envConfigs } from '@/config';
import { assignmentErrorResponse } from '@/modules/assignments/http';
import {
  createAssignmentNonVideoUpload,
  parseAssignmentNonVideoUpload,
} from '@/modules/media/assignment-upload';
import { assertLearnerAssignmentMediaScope } from '@/modules/submissions/service';
import { requireSafeMutationOrigin } from '@/lib/request-security';
import { respData } from '@/lib/resp';

async function POST({
  request,
  params,
}: {
  request: Request;
  params: { assignmentId: string };
}) {
  try {
    const current = await requireActiveSessionUser(request);
    requireSafeMutationOrigin(request, envConfigs.app_url);
    await assertLearnerAssignmentMediaScope({
      assignmentId: params.assignmentId,
      userId: current.user.id,
    });
    const parsed = await parseAssignmentNonVideoUpload(request);
    return respData(
      await createAssignmentNonVideoUpload({
        actorId: current.user.id,
        assignmentId: params.assignmentId,
        parsed,
      }),
      { status: 201 }
    );
  } catch (error) {
    return assignmentErrorResponse(error);
  }
}

export const Route = createFileRoute('/api/me/assignments/$assignmentId/media')(
  {
    server: { handlers: { POST } },
  }
);
