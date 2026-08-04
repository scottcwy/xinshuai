import { createFileRoute } from '@tanstack/react-router';

import { requireCoursePermission } from '@/core/auth/session';
import { submissionErrorResponse } from '@/modules/submissions/http';
import {
  getAdminSubmissionDetail,
  getSubmissionCourseId,
} from '@/modules/submissions/service';
import { respData } from '@/lib/resp';

async function GET({
  request,
  params,
}: {
  request: Request;
  params: { submissionId: string };
}) {
  try {
    const courseId = await getSubmissionCourseId(params.submissionId);
    await requireCoursePermission(request, courseId, 'submissions.read');
    return respData(await getAdminSubmissionDetail(params.submissionId));
  } catch (error) {
    return submissionErrorResponse(error);
  }
}

export const Route = createFileRoute('/api/admin/submissions/$submissionId')({
  server: { handlers: { GET } },
});
