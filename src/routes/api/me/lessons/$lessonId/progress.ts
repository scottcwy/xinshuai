import { createFileRoute } from '@tanstack/react-router';

import { requireActiveSessionUser } from '@/core/auth/session';
import { envConfigs } from '@/config';
import { learningErrorResponse } from '@/modules/learning/http';
import { updateLessonProgress } from '@/modules/learning/service';
import { requireSafeMutationOrigin } from '@/lib/request-security';
import { respData } from '@/lib/resp';

async function PUT({
  request,
  params,
}: {
  request: Request;
  params: { lessonId: string };
}) {
  try {
    const current = await requireActiveSessionUser(request);
    requireSafeMutationOrigin(request, envConfigs.app_url);
    const body = await request.json().catch(() => null);
    return respData(
      await updateLessonProgress(current.user.id, params.lessonId, body)
    );
  } catch (error) {
    return learningErrorResponse(error);
  }
}

export const Route = createFileRoute('/api/me/lessons/$lessonId/progress')({
  server: {
    handlers: { PUT },
  },
});
