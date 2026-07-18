import { createFileRoute } from '@tanstack/react-router';

import { courseErrorResponse } from '@/modules/courses/http';
import { getPublicCourse } from '@/modules/courses/public-service';
import { respData } from '@/lib/resp';

async function GET({ params }: { params: { courseId: string } }) {
  try {
    return respData(await getPublicCourse(params.courseId));
  } catch (error) {
    return courseErrorResponse(error);
  }
}

export const Route = createFileRoute('/api/public/courses/$courseId')({
  server: {
    handlers: { GET },
  },
});
