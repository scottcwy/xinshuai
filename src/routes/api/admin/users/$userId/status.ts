import { createFileRoute } from '@tanstack/react-router';

import { verifyCurrentPassword } from '@/core/auth/security';
import { requirePermission } from '@/core/auth/session';
import { envConfigs } from '@/config';
import { updateUserStatus } from '@/modules/users/service';
import { requireSafeMutationOrigin } from '@/lib/request-security';
import { respData, respErr } from '@/lib/resp';

function respondError(error: unknown) {
  const typed = error as { code?: unknown; message?: unknown } | null;
  const code = typeof typed?.code === 'string' ? typed.code : 'INTERNAL_ERROR';
  const message =
    typeof typed?.message === 'string' ? typed.message : '服务器内部错误';
  return respErr(code, message);
}

function isStatusBody(value: unknown): value is {
  isActive: boolean;
  currentPassword: string;
} {
  if (!value || typeof value !== 'object') return false;
  const keys = Object.keys(value);
  if (keys.some((key) => !['isActive', 'currentPassword'].includes(key))) {
    return false;
  }
  const body = value as Record<string, unknown>;
  return (
    typeof body.isActive === 'boolean' &&
    typeof body.currentPassword === 'string'
  );
}

async function PATCH({
  request,
  params,
}: {
  request: Request;
  params: { userId: string };
}) {
  try {
    const current = await requirePermission(request, 'users.write');
    requireSafeMutationOrigin(request, envConfigs.app_url);

    const body = await request.json().catch(() => null);
    if (!isStatusBody(body)) {
      return respErr(
        'USER_STATUS_INVALID',
        '请求必须包含 isActive 和 currentPassword'
      );
    }

    await verifyCurrentPassword(request, body.currentPassword);
    return respData(
      await updateUserStatus({
        actorId: current.user.id,
        userId: params.userId,
        isActive: body.isActive,
        requireEmailVerification: current.requireEmailVerification,
        request,
      })
    );
  } catch (error) {
    return respondError(error);
  }
}

export const Route = createFileRoute('/api/admin/users/$userId/status')({
  server: {
    handlers: { PATCH },
  },
});
