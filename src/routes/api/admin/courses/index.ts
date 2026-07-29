import { createFileRoute } from '@tanstack/react-router';

import { requireAdminPermission, requirePermission } from '@/core/auth/session';
import { envConfigs } from '@/config';
import {
  createCourse,
  listCoursesForUser,
} from '@/modules/courses/content-service';
import { courseErrorResponse } from '@/modules/courses/http';
import { parseAdminCourseListFilters } from '@/modules/courses/list-policy';
import { isValidAccessDays } from '@/lib/access-days';
import { requireSafeMutationOrigin } from '@/lib/request-security';
import { parsePageParams, respData, respErr, respPage } from '@/lib/resp';

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object';
}

async function GET({ request }: { request: Request }) {
  try {
    const current = await requirePermission(request, 'courses.read');
    const { searchParams } = new URL(request.url);
    const { page, pageSize } = parsePageParams(searchParams);
    const filters = parseAdminCourseListFilters(searchParams);
    const result = await listCoursesForUser(current.user.id, {
      page,
      pageSize,
      ...filters,
    });
    return respPage(result.items, result.total, page, pageSize);
  } catch (error) {
    return courseErrorResponse(error);
  }
}

async function POST({ request }: { request: Request }) {
  try {
    const current = await requireAdminPermission(request, 'courses.write');
    requireSafeMutationOrigin(request, envConfigs.app_url);
    const body = await request.json().catch(() => null);
    if (!isRecord(body) || typeof body.title !== 'string') {
      return respErr('VALIDATION_ERROR', 'title 必须是非空字符串');
    }
    if (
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
      (body.sortOrder !== undefined && !Number.isInteger(body.sortOrder))
    ) {
      return respErr('VALIDATION_ERROR', '课程字段类型无效');
    }

    const result = await createCourse({
      title: body.title,
      category: body.category as string | undefined,
      excerpt: body.excerpt as string | undefined,
      contentHtml: body.contentHtml as string | undefined,
      coverAssetId: body.coverAssetId as string | null | undefined,
      accessPolicy: body.accessPolicy as string | undefined,
      accessDays: body.accessDays as number | null | undefined,
      sortOrder: body.sortOrder as number | undefined,
      createdBy: current.user.id,
    });
    return respData(result, { status: 201 });
  } catch (error) {
    return courseErrorResponse(error);
  }
}

export const Route = createFileRoute('/api/admin/courses/')({
  server: {
    handlers: { GET, POST },
  },
});
