import { createFileRoute } from '@tanstack/react-router';

import { ROLES } from '@/core/auth/rbac';
import {
  requireActiveSessionUser,
  requireCoursePermission,
} from '@/core/auth/session';
import { envConfigs } from '@/config';
import {
  assignmentAuditContext,
  assignmentErrorResponse,
} from '@/modules/assignments/http';
import {
  getSubmissionReviewCourseId,
  invalidateSubmissionReview,
} from '@/modules/assignments/service';
import { getUserRoles } from '@/modules/rbac/service';
import { requireSafeMutationOrigin } from '@/lib/request-security';
import { respData, respErr } from '@/lib/resp';

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object';
}

async function POST({
  request,
  params,
}: {
  request: Request;
  params: { reviewId: string };
}) {
  try {
    await requireActiveSessionUser(request);
    const courseId = await getSubmissionReviewCourseId(params.reviewId);
    const current = await requireCoursePermission(
      request,
      courseId,
      'submissions.review'
    );
    requireSafeMutationOrigin(request, envConfigs.app_url);
    const body = await request.json().catch(() => null);
    if (!isRecord(body)) {
      return respErr('VALIDATION_ERROR', '撤回参数无效');
    }
    // Spec §7: teachers may only invalidate their own reviews; admins any.
    const roles = await getUserRoles(current.user.id);
    const actorIsAdmin = roles.some(
      (role: { roleName: string }) => role.roleName === ROLES.ADMIN
    );
    return respData(
      await invalidateSubmissionReview({
        reviewId: params.reviewId,
        reason: body.reason,
        actorId: current.user.id,
        actorIsAdmin,
        auditContext: assignmentAuditContext(request),
      })
    );
  } catch (error) {
    return assignmentErrorResponse(error);
  }
}

export const Route = createFileRoute(
  '/api/admin/submission-reviews/$reviewId/invalidate'
)({
  server: {
    handlers: { POST },
  },
});
