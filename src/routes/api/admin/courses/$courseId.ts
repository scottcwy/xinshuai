import { createFileRoute } from '@tanstack/react-router';

import { requireCoursePermission } from '@/core/auth/session';
import { envConfigs } from '@/config';
import { requestAuditContext } from '@/modules/audit/service';
import {
  getCourseWithStructure,
  softDeleteCourse,
  updateCourse,
} from '@/modules/courses/content-service';
import { courseErrorResponse } from '@/modules/courses/http';
import { isValidAccessDays } from '@/lib/access-days';
import { requireSafeMutationOrigin } from '@/lib/request-security';
import { respData, respErr } from '@/lib/resp';

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object';
}

async function GET({
  request,
  params,
}: {
  request: Request;
  params: { courseId: string };
}) {
  try {
    await requireCoursePermission(request, params.courseId, 'courses.read');
    return respData(await getCourseWithStructure(params.courseId));
  } catch (error) {
    return courseErrorResponse(error);
  }
}

async function PATCH({
  request,
  params,
}: {
  request: Request;
  params: { courseId: string };
}) {
  try {
    const current = await requireCoursePermission(
      request,
      params.courseId,
      'courses.write'
    );
    requireSafeMutationOrigin(request, envConfigs.app_url);
    const body = await request.json().catch(() => null);
    if (!isRecord(body)) return respErr('VALIDATION_ERROR', '请求参数无效');
    if (
      (body.title !== undefined && typeof body.title !== 'string') ||
      (body.category !== undefined && typeof body.category !== 'string') ||
      (body.excerpt !== undefined && typeof body.excerpt !== 'string') ||
      (body.contentHtml !== undefined &&
        typeof body.contentHtml !== 'string') ||
      (body.coverAssetId !== undefined &&
        body.coverAssetId !== null &&
        typeof body.coverAssetId !== 'string') ||
      (body.accessPolicy !== undefined &&
        typeof body.accessPolicy !== 'string') ||
      (body.accessDays !== undefined &&
        body.accessDays !== null &&
        !isValidAccessDays(body.accessDays)) ||
      (body.sortOrder !== undefined && !Number.isInteger(body.sortOrder)) ||
      !Number.isInteger(body.expectedDraftVersion)
    ) {
      return respErr('VALIDATION_ERROR', '课程字段类型无效');
    }
    return respData(
      await updateCourse(
        params.courseId,
        {
          title: body.title as string | undefined,
          category: body.category as string | undefined,
          excerpt: body.excerpt as string | undefined,
          contentHtml: body.contentHtml as string | undefined,
          coverAssetId: body.coverAssetId as string | null | undefined,
          accessPolicy: body.accessPolicy as string | undefined,
          accessDays: body.accessDays as number | null | undefined,
          sortOrder: body.sortOrder as number | undefined,
        },
        {
          expectedDraftVersion: body.expectedDraftVersion,
          actorId: current.user.id,
          auditContext: requestAuditContext(request),
        }
      )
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
  params: { courseId: string };
}) {
  try {
    const current = await requireCoursePermission(
      request,
      params.courseId,
      'courses.write'
    );
    requireSafeMutationOrigin(request, envConfigs.app_url);
    const body = await request.json().catch(() => null);
    if (!isRecord(body) || !Number.isInteger(body.expectedDraftVersion)) {
      return respErr('VALIDATION_ERROR', 'expectedDraftVersion 必须是整数');
    }
    return respData(
      await softDeleteCourse({
        courseId: params.courseId,
        expectedDraftVersion: body.expectedDraftVersion,
        actorId: current.user.id,
        auditContext: requestAuditContext(request),
      })
    );
  } catch (error) {
    return courseErrorResponse(error);
  }
}

export const Route = createFileRoute('/api/admin/courses/$courseId')({
  server: {
    handlers: { GET, PATCH, DELETE },
  },
});
