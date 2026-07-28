import { createFileRoute } from '@tanstack/react-router';

import { requireActiveSessionUser } from '@/core/auth/session';
import { envConfigs } from '@/config';
import {
  submissionAuditContext,
  submissionErrorResponse,
} from '@/modules/submissions/http';
import {
  createSubmission,
  listSubmissionsForLearner,
} from '@/modules/submissions/service';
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
  params: { assignmentId: string };
}) {
  try {
    const current = await requireActiveSessionUser(request);
    const { page, pageSize } = parsePageParams(
      new URL(request.url).searchParams
    );
    const result = await listSubmissionsForLearner({
      assignmentId: params.assignmentId,
      userId: current.user.id,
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
  params: { assignmentId: string };
}) {
  try {
    const current = await requireActiveSessionUser(request);
    requireSafeMutationOrigin(request, envConfigs.app_url);
    const body = await request.json().catch(() => null);
    if (
      !isRecord(body) ||
      typeof body.contentHtml !== 'string' ||
      typeof body.expectedAssignmentVersionId !== 'string'
    ) {
      return respErr(
        'VALIDATION_ERROR',
        'contentHtml 和 expectedAssignmentVersionId 必须是字符串'
      );
    }
    if (
      body.attachmentAssetIds !== undefined &&
      (!Array.isArray(body.attachmentAssetIds) ||
        !body.attachmentAssetIds.every((item) => typeof item === 'string'))
    ) {
      return respErr('VALIDATION_ERROR', 'attachmentAssetIds 必须是字符串数组');
    }

    return respData(
      await createSubmission({
        assignmentId: params.assignmentId,
        userId: current.user.id,
        contentHtml: body.contentHtml,
        attachmentAssetIds: body.attachmentAssetIds,
        expectedAssignmentVersionId: body.expectedAssignmentVersionId,
        auditContext: submissionAuditContext(request),
      }),
      { status: 201 }
    );
  } catch (error) {
    return submissionErrorResponse(error);
  }
}

export const Route = createFileRoute(
  '/api/me/assignments/$assignmentId/submissions'
)({
  server: {
    handlers: { GET, POST },
  },
});
