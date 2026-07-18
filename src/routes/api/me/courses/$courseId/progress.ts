import { createFileRoute } from '@tanstack/react-router';

import { requireActiveSessionUser } from '@/core/auth/session';
import { learningErrorResponse } from '@/modules/learning/http';
import { listCourseProgress } from '@/modules/learning/service';
import { parsePageParams, respPage } from '@/lib/resp';

async function GET({
  request,
  params,
}: {
  request: Request;
  params: { courseId: string };
}) {
  try {
    const current = await requireActiveSessionUser(request);
    const { page, pageSize } = parsePageParams(
      new URL(request.url).searchParams
    );
    const result = await listCourseProgress({
      userId: current.user.id,
      courseId: params.courseId,
      page,
      pageSize,
    });
    return respPage(result.items, result.total, page, pageSize);
  } catch (error) {
    return learningErrorResponse(error);
  }
}

export const Route = createFileRoute('/api/me/courses/$courseId/progress')({
  server: {
    handlers: { GET },
  },
});
