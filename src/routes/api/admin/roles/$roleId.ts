import { createFileRoute } from '@tanstack/react-router';

import { verifyCurrentPassword } from '@/core/auth/security';
import { requirePermission } from '@/core/auth/session';
import { envConfigs } from '@/config';
import { requestAuditContext } from '@/modules/audit/service';
import { deleteRole, updateRole } from '@/modules/rbac/service';
import { requireSafeMutationOrigin } from '@/lib/request-security';
import { respData, respErr, respOk } from '@/lib/resp';

function respondError(error: unknown) {
  const typed = error as { code?: unknown; message?: unknown } | null;
  const code = typeof typed?.code === 'string' ? typed.code : 'INTERNAL_ERROR';
  const message =
    typeof typed?.message === 'string' ? typed.message : '服务器内部错误';
  return respErr(code, message);
}

async function PATCH({
  request,
  params,
}: {
  request: Request;
  params: { roleId: string };
}) {
  try {
    const current = await requirePermission(request, 'roles.write');
    requireSafeMutationOrigin(request, envConfigs.app_url);

    const body = await request.json();
    if (!body || typeof body !== 'object') {
      return respErr('VALIDATION_ERROR', '请求参数无效');
    }
    const { name, title, description } = body as Record<string, unknown>;
    if (
      (name !== undefined && typeof name !== 'string') ||
      (title !== undefined && typeof title !== 'string') ||
      (description !== undefined && typeof description !== 'string')
    ) {
      return respErr('VALIDATION_ERROR', '角色参数无效');
    }

    const result = await updateRole(
      params.roleId,
      {
        name: name as string | undefined,
        title: title as string | undefined,
        description: description as string | undefined,
      },
      {
        actorId: current.user.id,
        auditContext: requestAuditContext(request),
      }
    );
    return respData(result);
  } catch (error) {
    return respondError(error);
  }
}

async function DELETE({
  request,
  params,
}: {
  request: Request;
  params: { roleId: string };
}) {
  try {
    const current = await requirePermission(request, 'roles.delete');
    requireSafeMutationOrigin(request, envConfigs.app_url);

    const body = await request.json().catch(() => ({}));
    const currentPassword =
      body && typeof body === 'object'
        ? (body as Record<string, unknown>).currentPassword
        : undefined;
    if (typeof currentPassword !== 'string') {
      return respErr('PASSWORD_REQUIRED', '当前密码不能为空');
    }
    await verifyCurrentPassword(request, currentPassword);
    await deleteRole(params.roleId, {
      actorId: current.user.id,
      auditContext: requestAuditContext(request),
    });
    return respOk();
  } catch (error) {
    return respondError(error);
  }
}

export const Route = createFileRoute('/api/admin/roles/$roleId')({
  server: {
    handlers: { PATCH, DELETE },
  },
});
