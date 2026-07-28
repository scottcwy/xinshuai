import { createFileRoute } from '@tanstack/react-router';

import { requireLessonPermission } from '@/core/auth/session';
import { envConfigs } from '@/config';
import { requestAuditContext } from '@/modules/audit/service';
import {
  softDeleteLesson,
  updateLesson,
} from '@/modules/courses/content-service';
import { courseErrorResponse } from '@/modules/courses/http';
import { requireSafeMutationOrigin } from '@/lib/request-security';
import { respData, respErr } from '@/lib/resp';

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object';
}

function validOptionalInteger(value: unknown) {
  return value === undefined || Number.isInteger(value);
}

async function PATCH({
  request,
  params,
}: {
  request: Request;
  params: { lessonId: string };
}) {
  try {
    const current = await requireLessonPermission(
      request,
      params.lessonId,
      'courses.write'
    );
    requireSafeMutationOrigin(request, envConfigs.app_url);
    const body = await request.json().catch(() => null);
    if (
      !isRecord(body) ||
      (body.title === undefined &&
        body.description === undefined &&
        body.videoAssetId === undefined &&
        body.assignmentId === undefined &&
        body.isRequired === undefined &&
        body.sortOrder === undefined) ||
      (body.title !== undefined && typeof body.title !== 'string') ||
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
      await updateLesson({
        lessonId: params.lessonId,
        title: body.title as string | undefined,
        description: body.description as string | undefined,
        videoAssetId: body.videoAssetId as string | null | undefined,
        assignmentId: body.assignmentId as string | null | undefined,
        isRequired: body.isRequired as boolean | undefined,
        sortOrder: body.sortOrder as number | undefined,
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
  params: { lessonId: string };
}) {
  try {
    const current = await requireLessonPermission(
      request,
      params.lessonId,
      'courses.write'
    );
    requireSafeMutationOrigin(request, envConfigs.app_url);
    const body = await request.json().catch(() => null);
    if (!isRecord(body) || !Number.isInteger(body.expectedDraftVersion)) {
      return respErr('VALIDATION_ERROR', 'expectedDraftVersion 必须是整数');
    }
    return respData(
      await softDeleteLesson({
        lessonId: params.lessonId,
        expectedDraftVersion: body.expectedDraftVersion,
        actorId: current.user.id,
        auditContext: requestAuditContext(request),
      })
    );
  } catch (error) {
    return courseErrorResponse(error);
  }
}

export const Route = createFileRoute('/api/admin/lessons/$lessonId')({
  server: { handlers: { PATCH, DELETE } },
});
