import { createFileRoute } from '@tanstack/react-router';

import { requireActiveSessionUser } from '@/core/auth/session';
import { learningErrorResponse } from '@/modules/learning/http';
import { getLearnerCourse } from '@/modules/learning/service';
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
    const courseVersionId =
      new URL(request.url).searchParams.get('courseVersionId') || undefined;
    return respData(
      await getLearnerCourse(
        current.user.id,
        params.courseId,
        new Date(),
        courseVersionId
      )
    );
  } catch (error) {
    return learningErrorResponse(error);
  }
}

export const Route = createFileRoute('/api/me/courses/$courseId')({
  server: {
    handlers: { GET },
  },
});
