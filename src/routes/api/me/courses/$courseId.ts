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
    return respData(await getLearnerCourse(current.user.id, params.courseId));
  } catch (error) {
    return learningErrorResponse(error);
  }
}

export const Route = createFileRoute('/api/me/courses/$courseId')({
  server: {
    handlers: { GET },
  },
});
