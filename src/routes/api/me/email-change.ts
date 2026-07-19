import { createFileRoute } from '@tanstack/react-router';

import { verifyCurrentPassword } from '@/core/auth/security';
import { requireActiveSessionUser } from '@/core/auth/session';
import { envConfigs } from '@/config';
import {
  emailChangeErrorResponse,
  requestEmailChange,
} from '@/modules/user/email-change-service';
import { requireSafeMutationOrigin } from '@/lib/request-security';
import { respData, respErr } from '@/lib/resp';

function isEmailChangeBody(
  value: unknown
): value is { newEmail: string; currentPassword: string } {
  if (!value || typeof value !== 'object') return false;
  const keys = Object.keys(value).sort();
  if (
    keys.length !== 2 ||
    keys[0] !== 'currentPassword' ||
    keys[1] !== 'newEmail'
  ) {
    return false;
  }
  const body = value as Record<string, unknown>;
  return (
    typeof body.newEmail === 'string' &&
    typeof body.currentPassword === 'string'
  );
}

async function POST({ request }: { request: Request }) {
  try {
    const current = await requireActiveSessionUser(request);
    requireSafeMutationOrigin(request, envConfigs.app_url);

    const body = await request.json().catch(() => null);
    if (!isEmailChangeBody(body)) {
      return respErr(
        'EMAIL_CHANGE_INVALID',
        '请求必须包含 newEmail 和 currentPassword'
      );
    }

    await verifyCurrentPassword(request, body.currentPassword);
    const result = await requestEmailChange({
      userId: current.user.id,
      newEmail: body.newEmail,
      request,
    });
    return respData(result, { status: 202 });
  } catch (error) {
    const { code, message } = emailChangeErrorResponse(error);
    return respErr(code, message);
  }
}

export const Route = createFileRoute('/api/me/email-change')({
  server: {
    handlers: { POST },
  },
});
