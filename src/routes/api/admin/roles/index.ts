import { createFileRoute } from '@tanstack/react-router';
import { and, asc, count, desc, eq, like, or, type SQL } from 'drizzle-orm';

import { requirePermission } from '@/core/auth/session';
import { db } from '@/core/db';
import { envConfigs } from '@/config';
import { role } from '@/config/db/schema';
import { requestAuditContext } from '@/modules/audit/service';
import { createRole } from '@/modules/rbac/service';
import { requireSafeMutationOrigin } from '@/lib/request-security';
import { parsePageParams, respData, respErr, respPage } from '@/lib/resp';

function respondError(error: unknown) {
  const typed = error as { code?: unknown; message?: unknown } | null;
  const code = typeof typed?.code === 'string' ? typed.code : 'INTERNAL_ERROR';
  const message =
    typeof typed?.message === 'string' ? typed.message : '服务器内部错误';
  return respErr(code, message);
}

async function GET({ request }: { request: Request }) {
  try {
    await requirePermission(request, 'roles.read');

    const { searchParams } = new URL(request.url);
    const { page, pageSize, offset } = parsePageParams(searchParams);
    const search = searchParams.get('search')?.trim();
    const conditions: SQL[] = [eq(role.status, 'active')];
    if (search) {
      conditions.push(
        or(like(role.name, `%${search}%`), like(role.title, `%${search}%`))!
      );
    }
    const where = and(...conditions);

    const [totalResult] = await db()
      .select({ count: count() })
      .from(role)
      .where(where);
    const roles = await db()
      .select()
      .from(role)
      .where(where)
      .orderBy(desc(role.createdAt), asc(role.id))
      .limit(pageSize)
      .offset(offset);

    return respPage(roles, Number(totalResult?.count || 0), page, pageSize);
  } catch (error) {
    return respondError(error);
  }
}

async function POST({ request }: { request: Request }) {
  try {
    const current = await requirePermission(request, 'roles.write');
    requireSafeMutationOrigin(request, envConfigs.app_url);

    const body = await request.json();
    if (!body || typeof body !== 'object') {
      return respErr('VALIDATION_ERROR', '请求参数无效');
    }
    const { name, title, description } = body as Record<string, unknown>;
    if (typeof name !== 'string' || typeof title !== 'string') {
      return respErr('VALIDATION_ERROR', '角色名称和展示名称不能为空');
    }

    const result = await createRole(
      {
        name,
        title,
        description: typeof description === 'string' ? description : undefined,
      },
      {
        actorId: current.user.id,
        auditContext: requestAuditContext(request),
      }
    );
    return respData(result, { status: 201 });
  } catch (error) {
    return respondError(error);
  }
}

export const Route = createFileRoute('/api/admin/roles/')({
  server: {
    handlers: { GET, POST },
  },
});
