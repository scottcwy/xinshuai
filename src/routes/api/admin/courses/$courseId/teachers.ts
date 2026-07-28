import { createFileRoute } from '@tanstack/react-router';

import {
  requireAdminPermission,
  requireCoursePermission,
} from '@/core/auth/session';
import { envConfigs } from '@/config';
import { requestAuditContext } from '@/modules/audit/service';
import {
  getCourseTeachers,
  replaceCourseTeachers,
} from '@/modules/courses/service';
import { requireSafeMutationOrigin } from '@/lib/request-security';
import { respData, respErr } from '@/lib/resp';

function respondError(error: unknown) {
  const typed = error as { code?: unknown; message?: unknown } | null;
  const code = typeof typed?.code === 'string' ? typed.code : 'INTERNAL_ERROR';
  const message =
    typeof typed?.message === 'string' ? typed.message : '服务器内部错误';
  return respErr(code, message);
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
    return respData(await getCourseTeachers(params.courseId));
  } catch (error) {
    return respondError(error);
  }
}

async function PUT({
  request,
  params,
}: {
  request: Request;
  params: { courseId: string };
}) {
  try {
    const current = await requireAdminPermission(
      request,
      'courses.teachers.write'
    );
    requireSafeMutationOrigin(request, envConfigs.app_url);

    const body = await request.json();
    if (!body || typeof body !== 'object') {
      return respErr('VALIDATION_ERROR', '请求参数无效');
    }
    const teacherUserIds = (body as Record<string, unknown>).teacherUserIds;
    const expectedDraftVersion = (body as Record<string, unknown>)
      .expectedDraftVersion;
    if (
      !Array.isArray(teacherUserIds) ||
      !teacherUserIds.every((id) => typeof id === 'string') ||
      !Number.isInteger(expectedDraftVersion)
    ) {
      return respErr(
        'VALIDATION_ERROR',
        'teacherUserIds 必须是字符串数组且 expectedDraftVersion 必须是整数'
      );
    }

    await replaceCourseTeachers({
      courseId: params.courseId,
      teacherUserIds: teacherUserIds as string[],
      expectedDraftVersion,
      assignedBy: current.user.id,
      auditContext: requestAuditContext(request),
    });
    return respData(await getCourseTeachers(params.courseId));
  } catch (error) {
    return respondError(error);
  }
}

export const Route = createFileRoute('/api/admin/courses/$courseId/teachers')({
  server: {
    handlers: { GET, PUT },
  },
});
