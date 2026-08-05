import { createFileRoute } from '@tanstack/react-router';

import { requireChapterPermission } from '@/core/auth/session';
import { envConfigs } from '@/config';
import { requestAuditContext } from '@/modules/audit/service';
import {
  softDeleteChapter,
  updateChapter,
} from '@/modules/courses/content-service';
import { courseErrorResponse } from '@/modules/courses/http';
import { requireSafeMutationOrigin } from '@/lib/request-security';
import { respData, respErr } from '@/lib/resp';

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object';
}

async function PATCH({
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
    const unlockDay = isRecord(body) ? body.unlockDay : undefined;
    if (
      !isRecord(body) ||
      (body.title === undefined &&
        body.sortOrder === undefined &&
        body.unlockDay === undefined) ||
      (body.title !== undefined && typeof body.title !== 'string') ||
      (body.sortOrder !== undefined && !Number.isInteger(body.sortOrder)) ||
      (unlockDay !== undefined &&
        (typeof unlockDay !== 'number' ||
          !Number.isInteger(unlockDay) ||
          unlockDay < 1)) ||
      !Number.isInteger(body.expectedDraftVersion)
    ) {
      return respErr('VALIDATION_ERROR', '章节字段类型无效');
    }
    return respData(
      await updateChapter({
        chapterId: params.chapterId,
        title: body.title as string | undefined,
        sortOrder: body.sortOrder as number | undefined,
        unlockDay: body.unlockDay as number | undefined,
        expectedDraftVersion: body.expectedDraftVersion,
        actorId: current.user.id,
        auditContext: requestAuditContext(request),
      })
    );
  } catch (error) {
    return courseErrorResponse(error);
  }
}

async function DELETE({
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
    if (!isRecord(body) || !Number.isInteger(body.expectedDraftVersion)) {
      return respErr('VALIDATION_ERROR', 'expectedDraftVersion 必须是整数');
    }
    return respData(
      await softDeleteChapter({
        chapterId: params.chapterId,
        expectedDraftVersion: body.expectedDraftVersion,
        actorId: current.user.id,
        auditContext: requestAuditContext(request),
      })
    );
  } catch (error) {
    return courseErrorResponse(error);
  }
}

export const Route = createFileRoute('/api/admin/chapters/$chapterId')({
  server: { handlers: { PATCH, DELETE } },
});
