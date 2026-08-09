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
    if (
      !(await enforceDbRateLimit({
        key: `assignment-submission:${current.user.id}`,
        windowMs: 60 * 60 * 1000,
        limit: 10,
      }))
    ) {
      return respErr('RATE_LIMITED', '操作过于频繁，请稍后重试');
    }
    const body = await request.json().catch(() => null);
    if (
      !isRecord(body) ||
      typeof body.expectedAssignmentVersionId !== 'string' ||
      (body.courseVersionId !== undefined &&
        (typeof body.courseVersionId !== 'string' ||
          body.courseVersionId.trim().length === 0)) ||
      (body.lessonId !== undefined &&
        (typeof body.lessonId !== 'string' ||
          body.lessonId.trim().length === 0))
    ) {
      return respErr(
        'VALIDATION_ERROR',
        'expectedAssignmentVersionId 必须是字符串，版本和小节上下文必须是非空字符串'
      );
    }
    // Frozen spec §12: the client attachment list is never a security
    // source. Reject legacy payloads loudly instead of silently dropping them.
    if (
      Array.isArray(body.attachmentAssetIds) &&
      body.attachmentAssetIds.length > 0
    ) {
      return respErr(
        'SUBMISSION_ATTACHMENT_INVALID',
        '旧版附件参数已不再支持，请将附件作为正文媒体节点后重新提交'
      );
    }
    const hasContentDoc =
      body.contentDoc !== undefined && body.contentDoc !== null;
    const hasLegacyHtml = typeof body.contentHtml === 'string';
    if (!hasContentDoc && !hasLegacyHtml) {
      return respErr(
        'VALIDATION_ERROR',
        'contentDoc（Tiptap JSON）或兼容的 contentHtml 必须提供'
      );
    }

    return respData(
      await createSubmission({
        assignmentId: params.assignmentId,
        userId: current.user.id,
        courseVersionId: body.courseVersionId,
        lessonId: body.lessonId,
        contentDoc: hasContentDoc ? body.contentDoc : undefined,
        contentHtml: hasLegacyHtml ? body.contentHtml : undefined,
        documentSchemaVersion: body.documentSchemaVersion,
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
