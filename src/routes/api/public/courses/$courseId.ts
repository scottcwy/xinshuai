import { createFileRoute } from '@tanstack/react-router';

import { courseErrorResponse } from '@/modules/courses/http';
import { getPublicCourse } from '@/modules/courses/public-service';
import { PUBLIC_CONTENT_CACHE_HEADERS, respData } from '@/lib/resp';

async function GET({
  request,
  params,
}: {
  request: Request;
  params: { courseId: string };
}) {
  try {
    const courseVersionId =
      new URL(request.url).searchParams.get('courseVersionId') || undefined;
    return respData(await getPublicCourse(params.courseId, courseVersionId), {
      headers: PUBLIC_CONTENT_CACHE_HEADERS,
    });
  } catch (error) {
    return courseErrorResponse(error);
  }
}

export const Route = createFileRoute('/api/public/courses/$courseId')({
  server: {
    handlers: { GET },
  },
});
