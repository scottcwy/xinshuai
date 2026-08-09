import { createFileRoute } from '@tanstack/react-router';

import {
  requireActiveSessionUser,
  requireCoursePermission,
} from '@/core/auth/session';
import { envConfigs } from '@/config';
import {
  submissionAuditContext,
  submissionErrorResponse,
} from '@/modules/submissions/http';
import {
  createSubmissionReview,
  getSubmissionCourseId,
  listSubmissionReviews,
} from '@/modules/submissions/service';
import { enforceDbRateLimit } from '@/lib/rate-limit-db';
import { requireSafeMutationOrigin } from '@/lib/request-security';
import { parsePageParams, respData, respErr, respPage } from '@/lib/resp';

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object';
}

async function GET({
  request,
  params,
}: {
  request: Request;
  params: { submissionId: string };
}) {
  try {
    await requireActiveSessionUser(request);
    const courseId = await getSubmissionCourseId(params.submissionId);
    await requireCoursePermission(request, courseId, 'submissions.read');
    const { page, pageSize } = parsePageParams(
      new URL(request.url).searchParams
    );
    const result = await listSubmissionReviews({
      submissionId: params.submissionId,
      page,
      pageSize,
    });
    return respPage(result.items, result.total, page, pageSize);
  } catch (error) {
    return submissionErrorResponse(error);
  }
}

async function POST({
  request,
  params,
}: {
  request: Request;
  params: { submissionId: string };
}) {
  try {
    await requireActiveSessionUser(request);
    const courseId = await getSubmissionCourseId(params.submissionId);
    const current = await requireCoursePermission(
      request,
      courseId,
      'submissions.review'
    );
    requireSafeMutationOrigin(request, envConfigs.app_url);
    if (
      !(await enforceDbRateLimit({
        key: `grading:${current.user.id}`,
        windowMs: 60 * 60 * 1000,
        limit: 60,
      }))
    ) {
      return respErr('RATE_LIMITED', '操作过于频繁，请稍后重试');
    }

    const body = await request.json().catch(() => null);
    if (
      !isRecord(body) ||
      !Number.isInteger(body.grade) ||
      (typeof body.feedback !== 'string' && body.feedbackDoc === undefined)
    ) {
      return respErr('VALIDATION_ERROR', 'grade 和 feedback 参数无效');
    }

    return respData(
      await createSubmissionReview({
        submissionId: params.submissionId,
        reviewerId: current.user.id,
        grade: body.grade,
        feedback: body.feedback,
        feedbackDoc: body.feedbackDoc,
        auditContext: submissionAuditContext(request),
      }),
      { status: 201 }
    );
  } catch (error) {
    return submissionErrorResponse(error);
  }
}

export const Route = createFileRoute(
  '/api/admin/submissions/$submissionId/reviews'
)({
  server: {
    handlers: { GET, POST },
  },
});
