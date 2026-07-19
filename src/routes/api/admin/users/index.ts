import { createFileRoute } from '@tanstack/react-router';

import { requirePermission } from '@/core/auth/session';
import { listAdminUsers } from '@/modules/users/service';
import { parsePageParams, respData, respErr, respPage } from '@/lib/resp';

function respondError(error: unknown) {
  const typed = error as { code?: unknown; message?: unknown } | null;
  const code = typeof typed?.code === 'string' ? typed.code : 'INTERNAL_ERROR';
  const message =
    typeof typed?.message === 'string' ? typed.message : '服务器内部错误';
  return respErr(code, message);
}

function parseOptionalBoolean(value: string | null) {
  if (value === null) return undefined;
  if (value === 'true') return true;
  if (value === 'false') return false;
  throw new Error('VALIDATION_ERROR');
}

async function GET({ request }: { request: Request }) {
  try {
    await requirePermission(request, 'users.read');

    const { searchParams } = new URL(request.url);
    const { page, pageSize } = parsePageParams(searchParams);
    const searchValue = searchParams.get('search');
    const search = searchValue?.trim() || undefined;
    if (search && search.length > 100) {
      return respErr('VALIDATION_ERROR', 'search 不能超过100个字符');
    }

    const result = await listAdminUsers({
      page,
      pageSize,
      search,
      isActive: parseOptionalBoolean(searchParams.get('isActive')),
      emailVerified: parseOptionalBoolean(searchParams.get('emailVerified')),
      roleId: searchParams.get('roleId')?.trim() || undefined,
    });
    return respPage(result.items, result.total, page, pageSize);
  } catch (error) {
    return respondError(error);
  }
}

export const Route = createFileRoute('/api/admin/users/')({
  server: {
    handlers: { GET },
  },
});
