import { createFileRoute } from '@tanstack/react-router';

import { requireActiveSessionUser } from '@/core/auth/session';
import { envConfigs } from '@/config';
import {
  getProfile,
  profileErrorResponse,
  updateProfile,
} from '@/modules/user/profile-service';
import { requireSafeMutationOrigin } from '@/lib/request-security';
import { respData, respErr } from '@/lib/resp';

function isNameBody(value: unknown): value is { name: string } {
  if (!value || typeof value !== 'object') return false;
  if (Object.keys(value).length !== 1) return false;
  return (
    'name' in (value as object) &&
    typeof (value as { name: unknown }).name === 'string'
  );
}

async function GET({ request }: { request: Request }) {
  try {
    const current = await requireActiveSessionUser(request);
    return respData(await getProfile(current.user.id));
  } catch (error) {
    const { code, message } = profileErrorResponse(error);
    return respErr(code, message);
  }
}

async function PATCH({ request }: { request: Request }) {
  try {
    const current = await requireActiveSessionUser(request);
    requireSafeMutationOrigin(request, envConfigs.app_url);

    const body = await request.json().catch(() => null);
    if (!isNameBody(body)) {
      return respErr('PROFILE_NAME_INVALID', '请求必须包含 name 字段');
    }

    return respData(
      await updateProfile(current.user.id, { name: body.name }, request)
    );
  } catch (error) {
    const { code, message } = profileErrorResponse(error);
    return respErr(code, message);
  }
}

export const Route = createFileRoute('/api/me/profile')({
  server: {
    handlers: { GET, PATCH },
  },
});
