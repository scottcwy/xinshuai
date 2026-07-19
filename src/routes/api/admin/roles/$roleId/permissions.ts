import { createFileRoute } from '@tanstack/react-router';

import { verifyCurrentPassword } from '@/core/auth/security';
import { requirePermission } from '@/core/auth/session';
import { envConfigs } from '@/config';
import { requestAuditContext } from '@/modules/audit/service';
import {
  assignPermissionsToRole,
  getRolePermissions,
} from '@/modules/rbac/service';
import { requireSafeMutationOrigin } from '@/lib/request-security';
import { respData, respErr, respOk } from '@/lib/resp';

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
  params: { roleId: string };
}) {
  try {
    await requirePermission(request, 'roles.read');
    return respData(await getRolePermissions(params.roleId));
  } catch (error) {
    return respondError(error);
  }
}

async function PUT({
  request,
  params,
}: {
  request: Request;
  params: { roleId: string };
}) {
  try {
    const current = await requirePermission(request, 'roles.permissions.write');
    requireSafeMutationOrigin(request, envConfigs.app_url);

    const body = await request.json();
    if (!body || typeof body !== 'object') {
      return respErr('VALIDATION_ERROR', '请求参数无效');
    }
    const values = body as Record<string, unknown>;
    const permissionIds = values.permissionIds;
    const currentPassword = values.currentPassword;
    if (
      !Array.isArray(permissionIds) ||
      !permissionIds.every((id) => typeof id === 'string')
    ) {
      return respErr('VALIDATION_ERROR', 'permissionIds 必须是字符串数组');
    }
    if (typeof currentPassword !== 'string') {
      return respErr('PASSWORD_REQUIRED', '当前密码不能为空');
    }

    await verifyCurrentPassword(request, currentPassword);
    const permissions = await assignPermissionsToRole(
      params.roleId,
      permissionIds as string[],
      {
        actorId: current.user.id,
        auditContext: requestAuditContext(request),
      }
    );
    return respData(permissions);
  } catch (error) {
    return respondError(error);
  }
}

export const Route = createFileRoute('/api/admin/roles/$roleId/permissions')({
  server: {
    handlers: { GET, PUT },
  },
});
