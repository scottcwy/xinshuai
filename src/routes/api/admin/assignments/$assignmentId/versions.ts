import { createFileRoute } from '@tanstack/react-router';

import {
  requireActiveSessionUser,
  requireCoursePermission,
} from '@/core/auth/session';
import { assignmentErrorResponse } from '@/modules/assignments/http';
import {
  getAssignmentCourseId,
  listAssignmentVersions,
} from '@/modules/assignments/service';
import { parsePageParams, respPage } from '@/lib/resp';

async function GET({
  request,
  params,
}: {
  request: Request;
  params: { assignmentId: string };
}) {
  try {
    await requireActiveSessionUser(request);
    const courseId = await getAssignmentCourseId(params.assignmentId);
    await requireCoursePermission(request, courseId, 'assignments.read');
    const { page, pageSize } = parsePageParams(
      new URL(request.url).searchParams
    );
    const result = await listAssignmentVersions(params.assignmentId, {
      page,
      pageSize,
    });
    return respPage(result.items, result.total, page, pageSize);
  } catch (error) {
    return assignmentErrorResponse(error);
  }
}

export const Route = createFileRoute(
  '/api/admin/assignments/$assignmentId/versions'
)({
  server: {
    handlers: { GET },
  },
});
