import { createFileRoute } from '@tanstack/react-router';

import { requireActiveSessionUser } from '@/core/auth/session';
import { learningErrorResponse } from '@/modules/learning/http';
import { listLearnerCourses } from '@/modules/learning/service';
import { parsePageParams, respPage } from '@/lib/resp';

async function GET({ request }: { request: Request }) {
  try {
    const current = await requireActiveSessionUser(request);
    const { page, pageSize } = parsePageParams(
      new URL(request.url).searchParams
    );
    const result = await listLearnerCourses(current.user.id, {
      page,
      pageSize,
    });
    return respPage(result.items, result.total, page, pageSize);
  } catch (error) {
    return learningErrorResponse(error);
  }
}

export const Route = createFileRoute('/api/me/courses')({
  server: {
    handlers: { GET },
  },
});
