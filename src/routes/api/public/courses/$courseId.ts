import { createFileRoute } from '@tanstack/react-router';

import { courseErrorResponse } from '@/modules/courses/http';
import { getPublicCourse } from '@/modules/courses/public-service';
import { PUBLIC_CONTENT_CACHE_HEADERS, respData } from '@/lib/resp';

async function GET({ params }: { params: { courseId: string } }) {
  try {
    return respData(await getPublicCourse(params.courseId), {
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
