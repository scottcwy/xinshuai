import { createFileRoute } from '@tanstack/react-router';

import { requireActiveSessionUser } from '@/core/auth/session';
import { submissionErrorResponse } from '@/modules/submissions/http';
import { listLearnerCourseAssignments } from '@/modules/submissions/service';
import { respData } from '@/lib/resp';

async function GET({
  request,
  params,
}: {
  request: Request;
  params: { courseId: string };
}) {
  try {
    const current = await requireActiveSessionUser(request);
    return respData(
      await listLearnerCourseAssignments({
        courseId: params.courseId,
        userId: current.user.id,
      })
    );
  } catch (error) {
    return submissionErrorResponse(error);
  }
}

export const Route = createFileRoute('/api/me/courses/$courseId/assignments')({
  server: { handlers: { GET } },
});
