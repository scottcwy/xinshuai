import { createFileRoute } from '@tanstack/react-router';

import { requireActiveSessionUser } from '@/core/auth/session';
import { learningErrorResponse } from '@/modules/learning/http';
import { getLearnerLesson } from '@/modules/learning/service';
import { respData } from '@/lib/resp';

async function GET({
  request,
  params,
}: {
  request: Request;
  params: { lessonId: string };
}) {
  try {
    const current = await requireActiveSessionUser(request);
    return respData(await getLearnerLesson(current.user.id, params.lessonId));
  } catch (error) {
    return learningErrorResponse(error);
  }
}

export const Route = createFileRoute('/api/me/lessons/$lessonId')({
  server: {
    handlers: { GET },
  },
});
