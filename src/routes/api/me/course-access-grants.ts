import { createFileRoute } from '@tanstack/react-router';

import { requireActiveSessionUser } from '@/core/auth/session';
import { courseAccessErrorResponse } from '@/modules/course-access/http';
import { listMyCourseAccessGrants } from '@/modules/course-access/lifecycle-service';
import { parsePageParams, respPage } from '@/lib/resp';

async function GET({ request }: { request: Request }) {
  try {
    const current = await requireActiveSessionUser(request);
    const { page, pageSize } = parsePageParams(
      new URL(request.url).searchParams
    );
    const result = await listMyCourseAccessGrants({
      userId: current.user.id,
      page,
      pageSize,
    });
    return respPage(result.items, result.total, page, pageSize);
  } catch (error) {
    return courseAccessErrorResponse(error);
  }
}

export const Route = createFileRoute('/api/me/course-access-grants')({
  server: {
    handlers: { GET },
  },
});
