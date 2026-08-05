import { createFileRoute } from '@tanstack/react-router';

import { requireActiveSessionUser } from '@/core/auth/session';
import { submissionErrorResponse } from '@/modules/submissions/http';
import { getLearnerAssignmentSummary } from '@/modules/submissions/service';
import { respData } from '@/lib/resp';

async function GET({
  request,
  params,
}: {
  request: Request;
  params: { assignmentId: string };
}) {
  try {
    const current = await requireActiveSessionUser(request);
    const courseVersionId =
      new URL(request.url).searchParams.get('courseVersionId') || undefined;
    const lessonId =
      new URL(request.url).searchParams.get('lessonId') || undefined;
    return respData(
      await getLearnerAssignmentSummary({
        assignmentId: params.assignmentId,
        userId: current.user.id,
        courseVersionId,
        lessonId,
      })
    );
  } catch (error) {
    return submissionErrorResponse(error);
  }
}

export const Route = createFileRoute('/api/me/assignments/$assignmentId')({
  server: { handlers: { GET } },
});
