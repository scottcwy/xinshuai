import { createFileRoute } from '@tanstack/react-router';

import { courseErrorResponse } from '@/modules/courses/http';
import { listPublicCourses } from '@/modules/courses/public-service';
import { parsePageParams, respPage } from '@/lib/resp';

async function GET({ request }: { request: Request }) {
  try {
    const { page, pageSize } = parsePageParams(
      new URL(request.url).searchParams
    );
    const result = await listPublicCourses({ page, pageSize });
    return respPage(result.items, result.total, page, pageSize);
  } catch (error) {
    return courseErrorResponse(error);
  }
}

export const Route = createFileRoute('/api/public/courses')({
  server: {
    handlers: { GET },
  },
});
