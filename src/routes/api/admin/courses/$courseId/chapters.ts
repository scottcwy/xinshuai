import { createFileRoute } from '@tanstack/react-router';

import { requireCoursePermission } from '@/core/auth/session';
import { envConfigs } from '@/config';
import { requestAuditContext } from '@/modules/audit/service';
import { createChapter, listChapters } from '@/modules/courses/content-service';
import { courseErrorResponse } from '@/modules/courses/http';
import { requireSafeMutationOrigin } from '@/lib/request-security';
import { respData, respErr } from '@/lib/resp';

async function GET({
  request,
  params,
}: {
  request: Request;
  params: { courseId: string };
}) {
  try {
    await requireCoursePermission(request, params.courseId, 'courses.read');
    return respData(await listChapters(params.courseId));
  } catch (error) {
    return courseErrorResponse(error);
  }
}

async function POST({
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
    if (
      !body ||
      typeof body !== 'object' ||
      typeof (body as Record<string, unknown>).title !== 'string' ||
      !Number.isInteger(
        (body as Record<string, unknown>).expectedDraftVersion
      ) ||
      ((body as Record<string, unknown>).sortOrder !== undefined &&
        !Number.isInteger((body as Record<string, unknown>).sortOrder))
    ) {
      return respErr('VALIDATION_ERROR', '章节参数无效');
    }
    const values = body as Record<string, unknown>;
    return respData(
      await createChapter({
        courseId: params.courseId,
        title: values.title as string,
        sortOrder: values.sortOrder as number | undefined,
        expectedDraftVersion: values.expectedDraftVersion,
        actorId: current.user.id,
        auditContext: requestAuditContext(request),
      }),
      { status: 201 }
    );
  } catch (error) {
    return courseErrorResponse(error);
  }
}

export const Route = createFileRoute('/api/admin/courses/$courseId/chapters')({
  server: {
    handlers: { GET, POST },
  },
});
