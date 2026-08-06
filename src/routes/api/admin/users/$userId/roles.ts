import { createFileRoute } from '@tanstack/react-router';

import { verifyCurrentPassword } from '@/core/auth/security';
import { requirePermission } from '@/core/auth/session';
import { envConfigs } from '@/config';
import { requestAuditContext } from '@/modules/audit/service';
import { getUserRoles, replaceUserRoles } from '@/modules/rbac/service';
import { requireSafeMutationOrigin } from '@/lib/request-security';
import { respData, respErr } from '@/lib/resp';

function respondError(error: unknown) {
  const typed = error as { code?: unknown; message?: unknown } | null;
  const code = typeof typed?.code === 'string' ? typed.code : 'INTERNAL_ERROR';
  const message =
    typeof typed?.message === 'string' ? typed.message : '服务器内部错误';
  return respErr(code, message);
}

async function PUT({
  request,
  params,
}: {
  request: Request;
  params: { userId: string };
}) {
  try {
    const current = await requirePermission(request, 'users.roles.write');
    requireSafeMutationOrigin(request, envConfigs.app_url);

    const body = await request.json();
    if (!body || typeof body !== 'object') {
      return respErr('VALIDATION_ERROR', '请求参数无效');
    }
    const values = body as Record<string, unknown>;
    const roleIds = values.roleIds;
    const expectedRoleIds = values.expectedRoleIds;
    const currentPassword = values.currentPassword;
    if (
      !Array.isArray(roleIds) ||
      !roleIds.every((id) => typeof id === 'string')
    ) {
      return respErr('VALIDATION_ERROR', 'roleIds 必须是字符串数组');
    }
    if (typeof currentPassword !== 'string') {
      return respErr('PASSWORD_REQUIRED', '当前密码不能为空');
    }
    if (
      expectedRoleIds !== undefined &&
      (!Array.isArray(expectedRoleIds) ||
        !expectedRoleIds.every((id) => typeof id === 'string'))
    ) {
      return respErr('VALIDATION_ERROR', 'expectedRoleIds 必须是字符串数组');
    }

    await verifyCurrentPassword(request, currentPassword);
    await replaceUserRoles(
      params.userId,
      roleIds as string[],
      current.requireEmailVerification,
      {
        actorId: current.user.id,
        auditContext: requestAuditContext(request),
      },
      expectedRoleIds as string[] | undefined
    );
    return respData(await getUserRoles(params.userId));
  } catch (error) {
    return respondError(error);
  }
}

export const Route = createFileRoute('/api/admin/users/$userId/roles')({
  server: {
    handlers: { PUT },
  },
});
