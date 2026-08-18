import { createFileRoute } from '@tanstack/react-router';

import {
  requireActiveSessionUser,
  requireCoursePermission,
} from '@/core/auth/session';
import { listAdminLearnerLessonProgress } from '@/modules/progress/admin-service';
import { parseAdminLearnerLessonProgressParams } from '@/modules/progress/policy';
import { parsePageParams, respErr, respPage } from '@/lib/resp';

function respondError(error: unknown) {
  const typed = error as { code?: unknown; message?: unknown } | null;
  const code = typeof typed?.code === 'string' ? typed.code : 'INTERNAL_ERROR';
  if (code === 'INTERNAL_ERROR') return respErr(code);
  const message =
    typeof typed?.message === 'string' ? typed.message : '服务器内部错误';
  return respErr(code, message);
}

async function GET({
  request,
  params,
}: {
  request: Request;
  params: { userId: string };
}) {
  try {
    await requireActiveSessionUser(request);
    const { searchParams } = new URL(request.url);
    const { courseId } = parseAdminLearnerLessonProgressParams(searchParams);
    await requireCoursePermission(request, courseId, 'progress.read');
    const { page, pageSize } = parsePageParams(searchParams);
    const result = await listAdminLearnerLessonProgress({
      userId: params.userId,
      courseId,
      page,
      pageSize,
    });
    return respPage(result.items, result.total, page, pageSize, {
      headers: { 'Cache-Control': 'no-store' },
    });
  } catch (error) {
    return respondError(error);
  }
}

export const Route = createFileRoute('/api/admin/learner-progress/$userId')({
  server: {
    handlers: { GET },
  },
});
