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
    const values = (body || {}) as Record<string, unknown>;
    const unlockDay = values.unlockDay;
    if (
      typeof values.title !== 'string' ||
      !Number.isInteger(values.expectedDraftVersion) ||
      (values.sortOrder !== undefined && !Number.isInteger(values.sortOrder)) ||
      (unlockDay !== undefined &&
        (typeof unlockDay !== 'number' ||
          !Number.isInteger(unlockDay) ||
          unlockDay < 1))
    ) {
      return respErr('VALIDATION_ERROR', '章节参数无效');
    }
    return respData(
      await createChapter({
        courseId: params.courseId,
        title: values.title as string,
        sortOrder: values.sortOrder as number | undefined,
        unlockDay: values.unlockDay as number | undefined,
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
