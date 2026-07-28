import { createFileRoute } from '@tanstack/react-router';

import { requireChapterPermission } from '@/core/auth/session';
import { envConfigs } from '@/config';
import { requestAuditContext } from '@/modules/audit/service';
import { createLesson, listLessons } from '@/modules/courses/content-service';
import { courseErrorResponse } from '@/modules/courses/http';
import { requireSafeMutationOrigin } from '@/lib/request-security';
import { respData, respErr } from '@/lib/resp';

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object';
}

function validOptionalInteger(value: unknown) {
  return value === undefined || Number.isInteger(value);
}

async function GET({
  request,
  params,
}: {
  request: Request;
  params: { chapterId: string };
}) {
  try {
    await requireChapterPermission(request, params.chapterId, 'courses.read');
    return respData(await listLessons(params.chapterId));
  } catch (error) {
    return courseErrorResponse(error);
  }
}

async function POST({
  request,
  params,
}: {
  request: Request;
  params: { chapterId: string };
}) {
  try {
    const current = await requireChapterPermission(
      request,
      params.chapterId,
      'courses.write'
    );
    requireSafeMutationOrigin(request, envConfigs.app_url);
    const body = await request.json().catch(() => null);
    if (!isRecord(body) || typeof body.title !== 'string') {
      return respErr('VALIDATION_ERROR', 'title 必须是非空字符串');
    }
    if (
      (body.description !== undefined &&
        typeof body.description !== 'string') ||
      (body.videoAssetId !== undefined &&
        body.videoAssetId !== null &&
        typeof body.videoAssetId !== 'string') ||
      (body.assignmentId !== undefined &&
        body.assignmentId !== null &&
        typeof body.assignmentId !== 'string') ||
      (body.isRequired !== undefined && typeof body.isRequired !== 'boolean') ||
      !validOptionalInteger(body.sortOrder) ||
      !Number.isInteger(body.expectedDraftVersion)
    ) {
      return respErr('VALIDATION_ERROR', '小节字段类型无效');
    }
    return respData(
      await createLesson({
        chapterId: params.chapterId,
        title: body.title,
        description: body.description as string | undefined,
        videoAssetId: body.videoAssetId as string | null | undefined,
        assignmentId: body.assignmentId as string | null | undefined,
        isRequired: body.isRequired as boolean | undefined,
        sortOrder: body.sortOrder as number | undefined,
        expectedDraftVersion: body.expectedDraftVersion,
        actorId: current.user.id,
        auditContext: requestAuditContext(request),
      }),
      { status: 201 }
    );
  } catch (error) {
    return courseErrorResponse(error);
  }
}

export const Route = createFileRoute('/api/admin/chapters/$chapterId/lessons')({
  server: {
    handlers: { GET, POST },
  },
});
