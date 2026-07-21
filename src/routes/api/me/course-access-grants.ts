import { createFileRoute } from '@tanstack/react-router';

import { requireActiveSessionUser } from '@/core/auth/session';
import { courseAccessErrorResponse } from '@/modules/course-access/http';
import { listMyCourseAccessGrants } from '@/modules/course-access/lifecycle-service';
import { assertCourseAccessGrantCourseId } from '@/modules/course-access/policy';
import { parsePageParams, respPage } from '@/lib/resp';

async function GET({ request }: { request: Request }) {
  try {
    const current = await requireActiveSessionUser(request);
    const searchParams = new URL(request.url).searchParams;
    const { page, pageSize } = parsePageParams(searchParams);
    const courseIds = searchParams.getAll('courseId');
    const courseId = assertCourseAccessGrantCourseId(
      courseIds.length === 0
        ? undefined
        : courseIds.length === 1
          ? courseIds[0]
          : null
    );
    const result = await listMyCourseAccessGrants({
      userId: current.user.id,
      courseId,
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
