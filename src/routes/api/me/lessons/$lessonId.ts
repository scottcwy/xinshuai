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
    const courseVersionId =
      new URL(request.url).searchParams.get('courseVersionId') || undefined;
    return respData(
      await getLearnerLesson(
        current.user.id,
        params.lessonId,
        new Date(),
        courseVersionId
      )
    );
  } catch (error) {
    return learningErrorResponse(error);
  }
}

export const Route = createFileRoute('/api/me/lessons/$lessonId')({
  server: {
    handlers: { GET },
  },
});
