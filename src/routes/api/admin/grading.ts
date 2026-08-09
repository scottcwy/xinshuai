import { createFileRoute } from '@tanstack/react-router';

import { ROLES } from '@/core/auth/rbac';
import {
  requireAnyPermission,
  requireManagementRole,
} from '@/core/auth/session';
import { assignmentErrorResponse } from '@/modules/assignments/http';
import { listGradingQueue } from '@/modules/assignments/service';
import { getManagedCourseIds } from '@/modules/dashboard/service';
import { getUserRoles } from '@/modules/rbac/service';
import { enforceDbRateLimit } from '@/lib/rate-limit-db';
import { parsePageParams, respErr, respPage } from '@/lib/resp';

async function GET({ request }: { request: Request }) {
  try {
    const current = await requireManagementRole(request);
    await requireAnyPermission(request, ['submissions.read']);
    if (
      !(await enforceDbRateLimit({
        key: `grading:${current.user.id}`,
        windowMs: 60 * 60 * 1000,
        limit: 60,
      }))
    ) {
      return respErr('RATE_LIMITED', '操作过于频繁，请稍后重试');
    }
    const roles = await getUserRoles(current.user.id);
    const isAdmin = roles.some(
      (role: { roleName: string }) => role.roleName === ROLES.ADMIN
    );
    const courseIds = await getManagedCourseIds(current.user.id, isAdmin);
    const search = new URL(request.url).searchParams;
    const { page, pageSize } = parsePageParams(search);
    const status = search.get('status') || undefined;
    const courseId = search.get('courseId')?.trim() || undefined;
    const result = await listGradingQueue({
      courseIds,
      isAdmin,
      options: { page, pageSize, status, courseId },
    });
    return respPage(result.items, result.total, page, pageSize);
  } catch (error) {
    return assignmentErrorResponse(error);
  }
}

export const Route = createFileRoute('/api/admin/grading')({
  server: { handlers: { GET } },
});
