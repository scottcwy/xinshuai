import { createFileRoute } from '@tanstack/react-router';

import {
  requireActiveSessionUser,
  requireCoursePermission,
} from '@/core/auth/session';
import { submissionErrorResponse } from '@/modules/submissions/http';
import {
  getAssignmentCourseId,
  listSubmissionsForAdmin,
} from '@/modules/submissions/service';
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
    await requireCoursePermission(request, courseId, 'submissions.read');
    const { page, pageSize } = parsePageParams(
      new URL(request.url).searchParams
    );
    const result = await listSubmissionsForAdmin({
      assignmentId: params.assignmentId,
      page,
      pageSize,
    });
    return respPage(result.items, result.total, page, pageSize);
  } catch (error) {
    return submissionErrorResponse(error);
  }
}

export const Route = createFileRoute(
  '/api/admin/assignments/$assignmentId/submissions'
)({
  server: {
    handlers: { GET },
  },
});
