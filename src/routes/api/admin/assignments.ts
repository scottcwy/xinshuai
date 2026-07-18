import { createFileRoute } from '@tanstack/react-router';

import { requirePermission } from '@/core/auth/session';
import { envConfigs } from '@/config';
import {
  createAssignment,
  listAssignments,
} from '@/modules/courses/content-service';
import { courseErrorResponse } from '@/modules/courses/http';
import { requireSafeMutationOrigin } from '@/lib/request-security';
import { parsePageParams, respData, respErr, respPage } from '@/lib/resp';

async function GET({ request }: { request: Request }) {
  try {
    await requirePermission(request, 'assignments.read');
    const { searchParams } = new URL(request.url);
    const { page, pageSize } = parsePageParams(searchParams);
    const result = await listAssignments({ page, pageSize });
    return respPage(result.items, result.total, page, pageSize);
  } catch (error) {
    return courseErrorResponse(error);
  }
}

async function POST({ request }: { request: Request }) {
  try {
    await requirePermission(request, 'assignments.write');
    requireSafeMutationOrigin(request, envConfigs.app_url);
    const body = await request.json().catch(() => null);
    if (
      !body ||
      typeof body !== 'object' ||
      typeof (body as Record<string, unknown>).name !== 'string' ||
      ((body as Record<string, unknown>).contentHtml !== undefined &&
        typeof (body as Record<string, unknown>).contentHtml !== 'string') ||
      ((body as Record<string, unknown>).contentText !== undefined &&
        typeof (body as Record<string, unknown>).contentText !== 'string')
    ) {
      return respErr('VALIDATION_ERROR', '作业参数无效');
    }
    const values = body as Record<string, unknown>;
    return respData(
      await createAssignment({
        name: values.name as string,
        contentHtml: values.contentHtml as string | undefined,
        contentText: values.contentText as string | undefined,
      }),
      { status: 201 }
    );
  } catch (error) {
    return courseErrorResponse(error);
  }
}

export const Route = createFileRoute('/api/admin/assignments')({
  server: {
    handlers: { GET, POST },
  },
});
