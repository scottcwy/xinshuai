import { createFileRoute } from '@tanstack/react-router';

import {
  requireActiveSessionUser,
  requireCoursePermission,
} from '@/core/auth/session';
import { listAssignmentSubmissionsForGrading } from '@/modules/assignments/service';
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
    const searchParams = new URL(request.url).searchParams;
    const { page, pageSize } = parsePageParams(searchParams);
    const status = searchParams.get('status');
    // Spec §7: the grading queue is derived from facts; status filter
    // opts into the derived view while the legacy list stays intact.
    if (status !== null) {
      const result = await listAssignmentSubmissionsForGrading(
        params.assignmentId,
        { page, pageSize, status }
      );
      return respPage(result.items, result.total, page, pageSize);
    }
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
